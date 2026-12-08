import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createTestApp, registerUser, sleep, waitFor, type TestCtx } from './helpers';

interface SseEvent {
  event: string;
  data: any;
}

/** Minimal SSE client over node:http. */
function openSse(port: number, path: string, cookie: string) {
  const events: SseEvent[] = [];
  let comments = 0;
  let status = 0;
  let headers: http.IncomingHttpHeaders = {};
  const req = http.get({ host: '127.0.0.1', port, path, headers: { cookie, accept: 'text/event-stream' } }, (res) => {
    status = res.statusCode ?? 0;
    headers = res.headers;
    res.setEncoding('utf8');
    let buf = '';
    res.on('data', (chunk: string) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let event = 'message';
        let data = '';
        for (const line of block.split('\n')) {
          if (line.startsWith(':')) comments++;
          else if (line.startsWith('event: ')) event = line.slice(7);
          else if (line.startsWith('data: ')) data += line.slice(6);
        }
        if (data) events.push({ event, data: JSON.parse(data) });
      }
    });
  });
  req.on('error', () => {});
  return {
    events,
    get status() {
      return status;
    },
    get headers() {
      return headers;
    },
    get comments() {
      return comments;
    },
    close: () => req.destroy(),
  };
}

describe('hosting supervisor (fake worker)', () => {
  let ctx: TestCtx;
  let alice: Awaited<ReturnType<typeof registerUser>>;
  let port: number;
  let botId: string;

  before(async () => {
    ctx = await createTestApp();
    await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    port = (ctx.app.server.address() as AddressInfo).port;
    alice = await registerUser(ctx.app, 'alice');
    botId = (await alice.api.post('/api/bots', { name: 'Hosted', token: 'ok.token' })).body.id;
  });
  after(() => ctx.close());

  const bot = async (id = botId) => (await alice.api.get(`/api/bots/${id}`)).body;
  const logs = async (id = botId) => (await alice.api.get(`/api/bots/${id}/logs?limit=1000`)).body as { message: string; level: string }[];
  const countLogs = async (re: RegExp, id = botId) => (await logs(id)).filter((l) => re.test(l.message)).length;

  test('start → running, SSE events, logs persisted, stats, hot reload, stop', async () => {
    const sse = openSse(port, `/api/bots/${botId}/events`, alice.cookie);
    await waitFor(() => sse.events.length >= 2, 5000, 'initial SSE events');
    assert.equal(sse.status, 200);
    assert.match(String(sse.headers['content-type']), /text\/event-stream/);
    assert.deepEqual(sse.events[0], { event: 'status', data: { status: 'stopped', statusMessage: null } });
    assert.equal(sse.events[1].event, 'stats');
    assert.equal(sse.events[1].data.status, 'stopped');

    const started = await alice.api.post(`/api/bots/${botId}/start`);
    assert.equal(started.status, 200);
    assert.equal(started.body.status, 'starting');

    await waitFor(async () => (await bot()).status === 'running', 15_000, 'running');
    const b = await bot();
    assert.ok(b.startedAt);
    assert.equal(b.discordUsername, 'FakeBot', 'botUser from worker status is persisted');

    // second start is a no-op
    assert.equal((await alice.api.post(`/api/bots/${botId}/start`)).body.status, 'running');

    await waitFor(() => sse.events.some((e) => e.event === 'status' && e.data.status === 'running'), 5000, 'SSE running');
    const statuses = sse.events.filter((e) => e.event === 'status').map((e) => e.data.status);
    assert.deepEqual(statuses.slice(0, 3), ['stopped', 'starting', 'running']);
    await waitFor(() => sse.events.some((e) => e.event === 'log' && /fake worker running with 0 flows; private=false; db=true/.test(e.data.message)), 5000, 'SSE log');
    await waitFor(() => sse.events.some((e) => e.event === 'stats' && e.data.executions > 0), 5000, 'SSE stats');
    const statsEvt = sse.events.findLast((e) => e.event === 'stats')!.data;
    assert.equal(statsEvt.status, 'running');
    assert.equal(statsEvt.guildCount, 3);

    // persisted logs
    await waitFor(async () => (await countLogs(/fake worker running/)) === 1, 5000, 'persisted log');
    assert.equal(await countLogs(/secret leaked/), 0, 'GENIUS_SECRET is not passed to workers');

    // stats endpoint (memory from /proc on linux)
    const stats = (await alice.api.get(`/api/bots/${botId}/stats`)).body;
    assert.equal(stats.status, 'running');
    assert.ok(stats.executions > 0);
    assert.equal(stats.commandsRegistered, 2);
    if (process.platform === 'linux') assert.ok(typeof stats.memoryMb === 'number' && stats.memoryMb > 0);

    // metrics → overview
    await waitFor(async () => (await alice.api.get('/api/overview')).body.executions24h > 0, 5000, 'metrics');
    const ov = (await alice.api.get('/api/overview')).body;
    assert.equal(ov.botsRunning, 1);

    // hot reload on flow create / update / presence change
    const flow = (await alice.api.post(`/api/bots/${botId}/flows`, { name: 'Ping', triggerType: 'trigger.slash_command' })).body;
    await waitFor(async () => (await countLogs(/update received: 1 flows \[Ping\]/)) >= 1, 5000, 'update after create');
    await alice.api.patch(`/api/flows/${flow.id}`, { name: 'Pong' });
    await waitFor(async () => (await countLogs(/update received: 1 flows \[Pong\]/)) >= 1, 5000, 'update after rename');
    await alice.api.patch(`/api/flows/${flow.id}`, { enabled: false });
    await waitFor(async () => (await countLogs(/update received: 0 flows/)) >= 1, 5000, 'update after disable');
    await alice.api.patch(`/api/bots/${botId}`, { presence: { status: 'idle', activityType: null, activityText: '' } });
    await waitFor(async () => (await countLogs(/presence=idle/)) >= 1, 5000, 'update after presence');

    // log level filter (minimum severity)
    const errorsOnly = (await alice.api.get(`/api/bots/${botId}/logs?level=warn`)).body;
    assert.ok(errorsOnly.every((l: any) => l.level === 'warn' || l.level === 'error'));

    // stop
    const stopped = await alice.api.post(`/api/bots/${botId}/stop`);
    assert.equal(stopped.status, 200);
    assert.equal(stopped.body.status, 'stopped');
    assert.equal(stopped.body.startedAt, null);
    await waitFor(() => sse.events.findLast((e) => e.event === 'status')?.data.status === 'stopped', 5000, 'SSE stopped');
    await waitFor(async () => (await countLogs(/^Bot stopped\.$/)) === 1, 5000, 'stopped log');
    const after = (await alice.api.get(`/api/bots/${botId}/stats`)).body;
    assert.equal(after.status, 'stopped');
    assert.equal(after.memoryMb, null);
    sse.close();

    // clear logs
    assert.deepEqual((await alice.api.del(`/api/bots/${botId}/logs`)).body, { ok: true });
    assert.equal((await logs()).length, 0);
  });

  test('restart returns starting and comes back up', async () => {
    await alice.api.post(`/api/bots/${botId}/start`);
    await waitFor(async () => (await bot()).status === 'running', 15_000, 'running');
    const r = await alice.api.post(`/api/bots/${botId}/restart`);
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'starting');
    await waitFor(async () => (await bot()).status === 'running', 15_000, 'running again');
    assert.equal(await countLogs(/^Starting bot process/), 2);
    await alice.api.post(`/api/bots/${botId}/stop`);
  });

  test('crash → error + auto-restart with backoff; stop cancels pending restart', async () => {
    const id = (await alice.api.post('/api/bots', { name: 'Crashy', token: 'crash.token' })).body.id;
    await alice.api.post(`/api/bots/${id}/start`);
    await waitFor(async () => (await countLogs(/^Starting bot process/, id)) >= 3, 20_000, 'several restarts');
    const errLogs = (await logs(id)).filter((l) => /Restarting in/.test(l.message));
    assert.ok(errLogs.length >= 2);
    assert.match(errLogs[0].message, /Restarting in 100ms \(attempt 1\)/);
    assert.match(errLogs[1].message, /Restarting in 200ms \(attempt 2\)/);
    assert.ok((await logs(id)).some((l) => l.level === 'error' && /fake crash: boom/.test(l.message)), 'stderr captured');

    await waitFor(async () => (await bot(id)).status === 'error', 10_000, 'error status');
    assert.match((await bot(id)).statusMessage, /exit code 1/);

    const s = await alice.api.post(`/api/bots/${id}/stop`);
    assert.equal(s.body.status, 'stopped');
    const n = await countLogs(/^Starting bot process/, id);
    await sleep(800);
    assert.equal(await countLogs(/^Starting bot process/, id), n, 'no restarts after stop');
    assert.equal((await bot(id)).status, 'stopped');
  });

  test('crash without autoRestart → stays in error', async () => {
    const id = (await alice.api.post('/api/bots', { name: 'Crashy2', token: 'crash.token' })).body.id;
    await alice.api.patch(`/api/bots/${id}`, { autoRestart: false });
    await alice.api.post(`/api/bots/${id}/start`);
    await waitFor(async () => (await bot(id)).status === 'error', 15_000, 'error');
    await sleep(500);
    assert.equal(await countLogs(/^Starting bot process/, id), 1);
    assert.match((await bot(id)).statusMessage, /crashed \(exit code 1\)/);
  });

  test('fatal exit code → error, no restart', async () => {
    const id = (await alice.api.post('/api/bots', { name: 'Fatal', token: 'fatal.token' })).body.id;
    await alice.api.post(`/api/bots/${id}/start`);
    await waitFor(async () => (await countLogs(/fatal error/, id)) === 1, 15_000, 'fatal exit');
    const b = await bot(id);
    assert.equal(b.status, 'error');
    assert.equal(b.statusMessage, 'Invalid token (fake)');
    await sleep(600);
    assert.equal(await countLogs(/^Starting bot process/, id), 1, 'not restarted');
  });

  test('worker ignoring stop is SIGKILLed after the timeout', async () => {
    const id = (await alice.api.post('/api/bots', { name: 'Hang', token: 'hang.token' })).body.id;
    await alice.api.post(`/api/bots/${id}/start`);
    await waitFor(async () => (await bot(id)).status === 'running', 15_000, 'running');
    const t0 = Date.now();
    const res = await alice.api.post(`/api/bots/${id}/stop`);
    assert.equal(res.body.status, 'stopped');
    assert.ok(Date.now() - t0 >= 1400, 'waited for stop timeout');
    assert.equal(await countLogs(/killing the process/, id), 1);
  });

  test('deleting a running bot stops its worker', async () => {
    const id = (await alice.api.post('/api/bots', { name: 'Doomed', token: 'ok.token' })).body.id;
    await alice.api.post(`/api/bots/${id}/start`);
    await waitFor(async () => (await bot(id)).status === 'running', 15_000, 'running');
    assert.deepEqual((await alice.api.del(`/api/bots/${id}`)).body, { ok: true });
    assert.equal(ctx.app.supervisor.isAlive(id), false);
  });

  test('boot resets stale statuses and starts autoStart bots', async () => {
    const stale = (await alice.api.post('/api/bots', { name: 'Stale' })).body.id;
    ctx.app.db.prepare(`UPDATE bots SET status = 'running', started_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`).run(stale);
    await alice.api.patch(`/api/bots/${botId}`, { autoStart: true });
    ctx.app.supervisor.boot();
    const s = await bot(stale);
    assert.equal(s.status, 'stopped');
    assert.equal(s.startedAt, null);
    await waitFor(async () => (await bot()).status === 'running', 15_000, 'autoStart bot running');
  });
});
