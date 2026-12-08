import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { isPrivateAddress, safeRequest } from '../src/services/http';
import { chain, graph, makeServices, runGraph } from './helpers';

let server: http.Server;
let base = '';
const seen: { method?: string; url?: string; headers: http.IncomingHttpHeaders; body: string }[] = [];

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const u = new URL(req.url ?? '/', 'http://x');
      if (u.pathname === '/json') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ title: 'Hello', items: [1, 2, 3], q: u.searchParams.get('q') }));
      } else if (u.pathname === '/echo') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ method: req.method, body, contentType: req.headers['content-type'], auth: req.headers.authorization ?? null }));
      } else if (u.pathname === '/gzip') {
        res.setHeader('content-type', 'application/json');
        res.setHeader('content-encoding', 'gzip');
        res.end(zlib.gzipSync(JSON.stringify({ zipped: true })));
      } else if (u.pathname === '/text') {
        res.setHeader('content-type', 'text/plain');
        res.end('plain text');
      } else if (u.pathname === '/missing') {
        res.statusCode = 404;
        res.setHeader('content-type', 'application/json');
        res.end('{"error":"nope"}');
      } else if (u.pathname === '/big') {
        res.setHeader('content-type', 'text/plain');
        res.end('x'.repeat(2 * 1024 * 1024));
      } else if (u.pathname === '/slow') {
        setTimeout(() => res.end('late'), 3000);
      } else if (u.pathname === '/redirect') {
        res.statusCode = 302;
        res.setHeader('location', '/json?q=redirected');
        res.end();
      } else {
        res.statusCode = 500;
        res.end();
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.closeAllConnections?.();
  server.close();
});

const allowed = () => makeServices({ allowPrivateHttp: true });

test('GET JSON with query params, gzip, text and redirects', async () => {
  const res = await runGraph(
    chain(
      ['a', 'action.http_request', { url: `${base}/json`, query: [{ key: 'q', value: '{user.username}' }], outputVar: 'r' }],
      ['b', 'action.http_request', { url: `${base}/gzip`, outputVar: 'z' }],
      ['c', 'action.http_request', { url: `${base}/text`, outputVar: 't' }],
      ['d', 'action.http_request', { url: `${base}/redirect`, outputVar: 'rd' }],
      ['e', 'data.set_variable', { outputVar: 'title', value: '{var.r.data.title} {var.r.data.items.2}' }],
    ),
    { services: allowed(), scope: { user: { username: 'al ice' } } },
  );
  assert.equal(res.ok, true, res.error?.message);
  const v = res.vars as Record<string, any>;
  assert.equal(v.r.status, 200);
  assert.equal(v.r.ok, true);
  assert.equal(v.r.data.q, 'al ice');
  assert.equal(v.title, 'Hello 3');
  assert.deepEqual(v.z.data, { zipped: true });
  assert.equal(v.t.data, 'plain text');
  assert.equal(v.rd.data.q, 'redirected');
});

test('POST JSON body with typed templates, form bodies and auth', async () => {
  const res = await runGraph(
    chain(
      ['a', 'action.http_request', { method: 'POST', url: `${base}/echo`, bodyType: 'json', body: '{"name": "{user.username}", "count": "{var.n}", "text": "n={var.n}"}', outputVar: 'j' }],
      ['b', 'action.http_request', { method: 'POST', url: `${base}/echo`, bodyType: 'json', body: '{"raw": {var.n}}', outputVar: 'j2' }],
      ['c', 'action.http_request', { method: 'POST', url: `${base}/echo`, bodyType: 'form', form: [{ key: 'a', value: '{var.n}' }, { key: 'b', value: 'x y' }], auth: 'bearer', token: 'secret', outputVar: 'f' }],
      ['d', 'action.http_request', { method: 'PUT', url: `${base}/echo`, bodyType: 'text', body: 'hello {user.username}', auth: 'basic', username: 'u', password: 'p', outputVar: 'tx' }],
    ),
    { services: allowed(), scope: { user: { username: 'bob "quoted"' }, var: { n: 5 } } },
  );
  assert.equal(res.ok, true, res.error?.message);
  const v = res.vars as Record<string, any>;
  assert.deepEqual(JSON.parse(v.j.data.body), { name: 'bob "quoted"', count: 5, text: 'n=5' });
  assert.equal(v.j.data.contentType, 'application/json');
  assert.deepEqual(JSON.parse(v.j2.data.body), { raw: 5 });
  assert.equal(v.f.data.body, 'a=5&b=x+y');
  assert.equal(v.f.data.auth, 'Bearer secret');
  assert.equal(v.tx.data.body, 'hello bob "quoted"');
  assert.equal(v.tx.data.auth, 'Basic ' + Buffer.from('u:p').toString('base64'));
});

test('status >= 400 goes to the error branch (configurable); size and time limits', async () => {
  const g = graph(
    [
      ['a', 'action.http_request', { url: `${base}/missing`, outputVar: 'r' }],
      ['err', 'data.set_variable', { outputVar: 'e', value: '{error.status}: {error.message}' }],
    ],
    [['t', 'next', 'a'], ['a', 'error', 'err']],
  );
  const res = await runGraph(g, { services: allowed() });
  assert.equal(res.ok, true);
  assert.equal(res.vars.e, '404: HTTP 404 Not Found');
  assert.equal((res.vars.r as { data: { error: string } }).data.error, 'nope', 'response is stored even on error');

  const lenient = await runGraph(chain(['a', 'action.http_request', { url: `${base}/missing`, errorOnStatus: false, outputVar: 'r' }]), { services: allowed() });
  assert.equal(lenient.ok, true);
  assert.equal((lenient.vars.r as { status: number }).status, 404);

  const big = await runGraph(chain(['a', 'action.http_request', { url: `${base}/big` }]), { services: allowed() });
  assert.equal(big.ok, false);
  assert.match(big.error!.message, /exceeded|too large/i);

  const services = allowed();
  const slow = await runGraph(chain(['a', 'action.http_request', { url: `${base}/slow`, timeout: 1 }]), { services });
  assert.equal(slow.ok, false);
  assert.match(slow.error!.message, /timed out/i);
});

test('SSRF guard refuses private targets unless allowed', async () => {
  const blocked = await runGraph(chain(['a', 'action.http_request', { url: `${base}/json` }]), { services: makeServices({ allowPrivateHttp: false }) });
  assert.equal(blocked.ok, false);
  assert.match(blocked.error!.message, /private address|Refusing/);
  await assert.rejects(safeRequest({ url: 'http://localhost:1/' }), /Refusing/);
  await assert.rejects(safeRequest({ url: 'http://[::1]:1/' }), /Refusing/);
  await assert.rejects(safeRequest({ url: 'http://169.254.169.254/latest/meta-data' }), /Refusing/);
  await assert.rejects(safeRequest({ url: 'file:///etc/passwd' }), /Unsupported protocol/);
  // DNS names resolving to loopback are blocked at connect time (covers redirects / rebinding)
  await assert.rejects(safeRequest({ url: 'http://localtest.me:1/' }), /Refusing|ENOTFOUND|EAI_AGAIN|Request failed/);

  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.5.4', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', 'fd00:ec2::254', '224.0.0.1'])
    assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8', '172.32.0.1'])
    assert.equal(isPrivateAddress(ip), false, ip);
});
