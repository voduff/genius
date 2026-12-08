/**
 * Integration: the hosting supervisor driving the REAL runtime worker (packages/runtime/src/worker.ts).
 * No Discord connection is possible in tests, so we use a token that passes the (stubbed) API
 * validation but is malformed for the gateway: the worker must report a clear error and exit with
 * WORKER_EXIT_FATAL, and the supervisor must not restart it.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { WORKER_ENTRY } from '@genius/runtime';
import { createTestApp, registerUser, sleep, waitFor, type TestCtx } from './helpers';

describe('hosting supervisor (real runtime worker)', () => {
  let ctx: TestCtx;
  let alice: Awaited<ReturnType<typeof registerUser>>;

  before(async () => {
    ctx = await createTestApp({ config: { workerEntry: WORKER_ENTRY } as never });
    alice = await registerUser(ctx.app, 'alice');
  });
  after(() => ctx.close());

  test('malformed token → error status with message, fatal exit, no restart loop', async () => {
    const bot = (await alice.api.post('/api/bots', { name: 'Real', token: 'not-a-real-token' })).body;
    assert.equal(bot.hasToken, true);
    await alice.api.patch(`/api/bots/${bot.id}`, { autoRestart: true });

    const flow = (await alice.api.post(`/api/bots/${bot.id}/flows`, { name: 'ping', triggerType: 'trigger.slash_command' })).body;
    assert.equal(flow.graph.nodes[0].data.name, 'ping', 'command name prefilled from flow name');
    assert.equal(flow.warnings.filter((w: { severity: string }) => w.severity === 'error').length, 0);

    const started = await alice.api.post(`/api/bots/${bot.id}/start`);
    assert.equal(started.status, 200);

    const errored = await waitFor(async () => {
      const b = (await alice.api.get(`/api/bots/${bot.id}`)).body;
      return b.status === 'error' ? b : undefined;
    }, 20_000, 'bot error status');
    assert.ok(errored.statusMessage && errored.statusMessage.length > 5, `has a human message: ${errored.statusMessage}`);

    // Fatal exits must not trigger auto-restart.
    await sleep(2500);
    const later = (await alice.api.get(`/api/bots/${bot.id}`)).body;
    assert.equal(later.status, 'error');

    const logs = (await alice.api.get(`/api/bots/${bot.id}/logs?limit=200`)).body as { message: string }[];
    assert.ok(logs.length > 0, 'worker logs were persisted');
  });
});
