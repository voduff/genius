import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { buildApp, type BuildAppOptions } from '../src/app';

export const FAKE_WORKER = fileURLToPath(new URL('./fixtures/fake-worker.ts', import.meta.url));
export const BOT_USER_ID = '123456789012345678';
export const GUILD_ID = '222222222222222222';

/** Records Discord calls; tokens starting with "invalid" → 401, "netfail" → network error, else valid. */
export function fakeDiscordFetch() {
  const calls: { url: string; auth: string }[] = [];
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const auth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
    calls.push({ url, auth });
    const token = auth.replace(/^Bot /, '');
    if (token.startsWith('netfail')) throw new TypeError('fetch failed');
    if (token.startsWith('invalid')) return Response.json({ message: '401: Unauthorized', code: 0 }, { status: 401 });
    const p = new URL(url).pathname.replace('/api/v10', '');
    if (p === '/users/@me') return Response.json({ id: BOT_USER_ID, username: 'TestBot', avatar: 'abc123', bot: true });
    if (p === '/applications/@me') return Response.json({ id: BOT_USER_ID, name: 'TestBot' });
    if (p === '/users/@me/guilds') return Response.json([{ id: GUILD_ID, name: 'Test Server', icon: null }]);
    if (p === `/guilds/${GUILD_ID}/channels`)
      return Response.json([
        { id: '3', name: 'voice', type: 2, parent_id: '1', position: 2 },
        { id: '1', name: 'Text Channels', type: 4, parent_id: null, position: 0 },
        { id: '2', name: 'general', type: 0, parent_id: '1', position: 1 },
      ]);
    if (p === `/guilds/${GUILD_ID}/roles`)
      return Response.json([
        { id: GUILD_ID, name: '@everyone', color: 0, position: 0, managed: false },
        { id: '10', name: 'Mod', color: 0xff0000, position: 2, managed: false },
        { id: '11', name: 'TestBot', color: 0, position: 1, managed: true },
      ]);
    return Response.json({ message: 'Not found' }, { status: 404 });
  };
  return { fetch, calls };
}

export interface TestCtx {
  app: FastifyInstance;
  dir: string;
  discord: ReturnType<typeof fakeDiscordFetch>;
  close(): Promise<void>;
}

export async function createTestApp(opts: Partial<BuildAppOptions> & { setup?: (app: FastifyInstance) => void } = {}): Promise<TestCtx> {
  const dir = mkdtempSync(path.join(tmpdir(), 'genius-test-'));
  const discord = fakeDiscordFetch();
  const app = await buildApp({
    logger: false,
    fetch: discord.fetch,
    ...opts,
    config: { dataDir: dir, secret: 'test-secret', production: false, authRateLimit: 10_000, workerEntry: FAKE_WORKER, ...opts.config },
    supervisor: { backoffBaseMs: 100, backoffMaxMs: 400, stopTimeoutMs: 1500, updateDebounceMs: 30, logFlushMs: 20, ...opts.supervisor },
  });
  opts.setup?.(app);
  await app.ready();
  return {
    app,
    dir,
    discord,
    async close() {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export interface Res<T = any> {
  status: number;
  body: T;
  headers: Record<string, unknown>;
}

/** Small JSON client over app.inject with an optional session cookie. */
export function client(app: FastifyInstance, cookie?: string) {
  const call = async <T = any>(method: string, url: string, payload?: unknown): Promise<Res<T>> => {
    const res = await app.inject({
      method: method as any,
      url,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as any } : {}),
    });
    let body: any = undefined;
    try {
      body = res.body ? JSON.parse(res.body) : undefined;
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body, headers: res.headers as Record<string, unknown> };
  };
  return {
    get: <T = any>(u: string) => call<T>('GET', u),
    post: <T = any>(u: string, b: unknown = {}) => call<T>('POST', u, b),
    patch: <T = any>(u: string, b: unknown) => call<T>('PATCH', u, b),
    put: <T = any>(u: string, b: unknown) => call<T>('PUT', u, b),
    del: <T = any>(u: string) => call<T>('DELETE', u),
  };
}

/** Registers a user and returns its cookie + client. */
export async function registerUser(app: FastifyInstance, name: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: `${name}@example.com`, username: name, password: 'password123' },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  const setCookie = res.headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0] : String(setCookie);
  const cookie = raw.split(';')[0];
  return { cookie, user: JSON.parse(res.body).user, api: client(app, cookie) };
}

export async function waitFor<T>(fn: () => Promise<T | undefined | false> | T | undefined | false, timeoutMs = 10_000, label = 'condition'): Promise<T> {
  const start = Date.now();
  let last: unknown;
  while (Date.now() - start < timeoutMs) {
    try {
      const v = await fn();
      if (v) return v as T;
      last = v;
    } catch (err) {
      last = err;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${label} (last: ${last instanceof Error ? last.message : JSON.stringify(last)})`);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
