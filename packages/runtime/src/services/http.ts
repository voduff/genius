import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import type { LookupFunction } from 'node:net';

/* ───────────────────────── SSRF guard ───────────────────────── */

const blockedV4 = new net.BlockList();
for (const [addr, prefix] of [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local (incl. 169.254.169.254 metadata)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // TEST-NET-1
  ['192.88.99.0', 24], // 6to4 relay
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24], // TEST-NET-3
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved + broadcast
] as const)
  blockedV4.addSubnet(addr, prefix, 'ipv4');

const blockedV6 = new net.BlockList();
for (const [addr, prefix] of [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local (deprecated)
  ['ff00::', 8], // multicast
  ['2001:db8::', 32], // documentation
  ['100::', 64], // discard
  ['2001::', 32], // Teredo
  ['fd00:ec2::254', 128], // AWS IMDS v6
] as const)
  blockedV6.addSubnet(addr, prefix, 'ipv6');

/** Extract an embedded IPv4 from IPv4-mapped / compatible / NAT64 / 6to4 IPv6 addresses. */
function embeddedV4(addr: string): string | null {
  const a = addr.toLowerCase();
  const dotted = a.match(/^(?:::ffff:|::|64:ff9b::(?:1:)?|::ffff:0:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) return dotted[1];
  const hex = a.match(/^(?:::ffff:|64:ff9b::|::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  const sixToFour = a.match(/^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4}):/);
  if (sixToFour) {
    const hi = parseInt(sixToFour[1], 16);
    const lo = parseInt(sixToFour[2], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return null;
}

/** True when an IP literal points to loopback/private/link-local/CGNAT/metadata/reserved space. */
export function isPrivateAddress(address: string): boolean {
  const addr = address.replace(/^\[|\]$/g, '').split('%')[0];
  const family = net.isIP(addr);
  if (family === 4) return blockedV4.check(addr, 'ipv4');
  if (family === 6) {
    const v4 = embeddedV4(addr);
    if (v4 && net.isIPv4(v4)) return blockedV4.check(v4, 'ipv4');
    return blockedV6.check(addr, 'ipv6');
  }
  return true; // not an IP → refuse (caller passes resolved addresses only)
}

export class HttpBlockedError extends Error {
  code = 'HTTP_BLOCKED';
}

/** DNS lookup that refuses private targets — used as the socket `lookup`, so it also covers redirects and DNS rebinding. */
function guardedLookup(allowPrivate: boolean): LookupFunction {
  return ((hostname: string, options: dns.LookupOptions, callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, '', 0);
      const list = addresses as dns.LookupAddress[];
      if (!allowPrivate) {
        const bad = list.find((a) => isPrivateAddress(a.address));
        if (bad) return callback(new HttpBlockedError(`Refusing to connect to private address ${bad.address} (${hostname}).`), '', 0);
      }
      if (options.all) return callback(null, list);
      const first = list[0];
      if (!first) return callback(new Error(`No address for ${hostname}`), '', 0);
      callback(null, first.address, first.family);
    });
  }) as LookupFunction;
}

/* ───────────────────────── request ───────────────────────── */

export interface SafeRequestOptions {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  maxBytes?: number;
  allowPrivate?: boolean;
  maxRedirects?: number;
  signal?: AbortSignal;
}

export interface SafeResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: Buffer;
  url: string;
}

export class HttpError extends Error {
  constructor(
    message: string,
    public code: string,
    public status?: number,
  ) {
    super(message);
  }
}

export async function safeRequest(opts: SafeRequestOptions): Promise<SafeResponse> {
  const timeoutMs = Math.max(100, opts.timeoutMs ?? 10_000);
  const maxBytes = opts.maxBytes ?? 1024 * 1024;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new HttpError(`Request timed out after ${Math.round(timeoutMs / 100) / 10}s`, 'HTTP_TIMEOUT')), timeoutMs);
  const onAbort = () => controller.abort(opts.signal?.reason);
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    let url = new URL(opts.url);
    let method = (opts.method ?? 'GET').toUpperCase();
    let body = opts.body;
    let headers = { ...(opts.headers ?? {}) };
    for (let redirects = 0; ; redirects++) {
      const res = await requestOnce(url, method, headers, body, maxBytes, !!opts.allowPrivate, controller.signal);
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location && redirects < (opts.maxRedirects ?? 5)) {
        const next = new URL(res.headers.location, url);
        if (next.origin !== url.origin) {
          headers = Object.fromEntries(Object.entries(headers).filter(([k]) => !['authorization', 'cookie'].includes(k.toLowerCase())));
        }
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
          method = 'GET';
          body = undefined;
        }
        url = next;
        continue;
      }
      return res;
    }
  } catch (e) {
    if (controller.signal.aborted && controller.signal.reason instanceof Error) throw controller.signal.reason;
    throw e;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

function requestOnce(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: string | Buffer | undefined,
  maxBytes: number,
  allowPrivate: boolean,
  signal: AbortSignal,
): Promise<SafeResponse> {
  return new Promise((resolve, reject) => {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return reject(new HttpError(`Unsupported protocol ${url.protocol}`, 'HTTP_PROTOCOL'));
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !allowPrivate && isPrivateAddress(host)) return reject(new HttpBlockedError(`Refusing to connect to private address ${host}.`));
    if (!allowPrivate && (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal'))) return reject(new HttpBlockedError(`Refusing to connect to ${host}.`));
    const lib = url.protocol === 'https:' ? https : http;
    const hdrs: Record<string, string> = { 'user-agent': 'GeniusBot/1.0 (+discord bot)', 'accept-encoding': 'gzip, deflate, br', ...headers };
    if (body !== undefined && !Object.keys(hdrs).some((k) => k.toLowerCase() === 'content-length')) hdrs['content-length'] = String(Buffer.byteLength(body));
    const req = lib.request(
      url,
      { method, headers: hdrs, lookup: guardedLookup(allowPrivate), signal },
      (res) => {
        const status = res.statusCode ?? 0;
        const outHeaders: Record<string, string> = {};
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) outHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
        if ([301, 302, 303, 307, 308].includes(status) && outHeaders.location) {
          res.resume();
          return resolve({ status, statusText: res.statusMessage ?? '', headers: outHeaders, body: Buffer.alloc(0), url: url.toString() });
        }
        const declared = Number(outHeaders['content-length']);
        if (Number.isFinite(declared) && declared > maxBytes) {
          res.destroy();
          return reject(new HttpError(`Response too large (${declared} bytes, limit ${maxBytes})`, 'HTTP_TOO_LARGE', status));
        }
        let stream: NodeJS.ReadableStream = res;
        const enc = (outHeaders['content-encoding'] ?? '').toLowerCase();
        if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
        else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
        else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on('data', (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            res.destroy();
            (stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
            reject(new HttpError(`Response exceeded ${maxBytes} bytes`, 'HTTP_TOO_LARGE', status));
            return;
          }
          chunks.push(c);
        });
        stream.on('end', () => resolve({ status, statusText: res.statusMessage ?? '', headers: outHeaders, body: Buffer.concat(chunks), url: url.toString() }));
        stream.on('error', (e: Error) => reject(new HttpError(`Failed to read response: ${e.message}`, 'HTTP_READ')));
      },
    );
    req.on('error', (e: Error & { code?: string }) => {
      if (e instanceof HttpBlockedError || e.name === 'AbortError') return reject(signal.reason instanceof Error ? signal.reason : e);
      // node wraps lookup errors; unwrap our guard error
      const cause = (e as { cause?: unknown }).cause;
      if (cause instanceof HttpBlockedError) return reject(cause);
      reject(new HttpError(`Request failed: ${e.message}`, e.code ?? 'HTTP_NETWORK'));
    });
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/** Download a binary resource (images/files) through the SSRF guard. */
export async function downloadBuffer(url: string, opts: { allowPrivate: boolean; maxBytes?: number; timeoutMs?: number; signal?: AbortSignal }): Promise<{ data: Buffer; contentType: string; name: string }> {
  const res = await safeRequest({ url, allowPrivate: opts.allowPrivate, maxBytes: opts.maxBytes ?? 8 * 1024 * 1024, timeoutMs: opts.timeoutMs ?? 15_000, signal: opts.signal });
  if (res.status >= 400) throw new HttpError(`Download failed: HTTP ${res.status} for ${url}`, 'HTTP_STATUS', res.status);
  const pathname = new URL(res.url).pathname;
  const name = decodeURIComponent(pathname.split('/').pop() || 'file') || 'file';
  return { data: res.body, contentType: res.headers['content-type'] ?? 'application/octet-stream', name };
}
