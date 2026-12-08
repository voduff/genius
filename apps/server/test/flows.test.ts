import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestApp, registerUser, type TestCtx } from './helpers';

describe('flows', () => {
  let ctx: TestCtx;
  let alice: Awaited<ReturnType<typeof registerUser>>;
  let bob: Awaited<ReturnType<typeof registerUser>>;
  let botId: string;
  before(async () => {
    ctx = await createTestApp();
    alice = await registerUser(ctx.app, 'alice');
    bob = await registerUser(ctx.app, 'bob');
    botId = (await alice.api.post('/api/bots', { name: 'B' })).body.id;
  });
  after(() => ctx.close());

  let cmdId: string;

  test('create with triggerType bootstraps a trigger node with defaults', async () => {
    const res = await alice.api.post(`/api/bots/${botId}/flows`, { name: 'Ping', triggerType: 'trigger.slash_command' });
    assert.equal(res.status, 201);
    const f = res.body;
    cmdId = f.id;
    assert.equal(f.botId, botId);
    assert.equal(f.kind, 'command');
    assert.equal(f.triggerType, 'trigger.slash_command');
    assert.equal(f.nodeCount, 1);
    assert.equal(f.enabled, true);
    assert.equal(f.description, '');
    assert.equal(f.marketplaceItemId, null);
    assert.equal(f.graph.nodes.length, 1);
    const n = f.graph.nodes[0];
    assert.equal(n.type, 'trigger.slash_command');
    assert.deepEqual(n.position, { x: 0, y: 0 });
    assert.equal(n.data.dmPermission, false);
    assert.equal(n.data.ephemeral, false);
    assert.deepEqual(f.graph.edges, []);
    assert.ok(Array.isArray(f.warnings));
  });

  test('event trigger → kind event; unknown trigger → 400; empty flow allowed', async () => {
    const ev = await alice.api.post(`/api/bots/${botId}/flows`, { name: 'On message', triggerType: 'trigger.message_create' });
    assert.equal(ev.body.kind, 'event');
    assert.equal(ev.body.graph.nodes[0].data.ignoreBots, true);

    const bad = await alice.api.post(`/api/bots/${botId}/flows`, { name: 'X', triggerType: 'action.send_message' });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.fields.triggerType);

    const empty = await alice.api.post(`/api/bots/${botId}/flows`, { name: 'Empty' });
    assert.equal(empty.status, 201);
    assert.equal(empty.body.triggerType, null);
    assert.equal(empty.body.kind, 'event');
    assert.equal(empty.body.nodeCount, 0);
  });

  test('malformed graph → 400; semantic issues still save', async () => {
    const bad = await alice.api.patch(`/api/flows/${cmdId}`, { graph: { nodes: [{ id: 'a' }], edges: [] } });
    assert.equal(bad.status, 400);
    assert.ok(Object.keys(bad.body.fields).some((k) => k.startsWith('graph.nodes.0')));

    // dangling edge + unknown block: allowed
    const weird = await alice.api.patch(`/api/flows/${cmdId}`, {
      graph: {
        nodes: [
          { id: 't', type: 'trigger.slash_command', position: { x: 0, y: 0 }, data: { name: 'ping', description: 'd' } },
          { id: 'x', type: 'action.does_not_exist', position: { x: 300, y: 0 }, data: {} },
        ],
        edges: [{ id: 'e1', source: 't', sourceHandle: 'next', target: 'missing' }],
      },
    });
    assert.equal(weird.status, 200);
    assert.equal(weird.body.nodeCount, 2);
  });

  test('update derives kind / triggerType / nodeCount on save', async () => {
    const graph = {
      nodes: [
        { id: 't', type: 'trigger.message_create', position: { x: 0, y: 0 }, data: { ignoreBots: true } },
        { id: 's', type: 'action.send_message', position: { x: 300, y: 0 }, data: { content: 'hi' } },
        { id: 'r', type: 'action.react', position: { x: 600, y: 0 }, data: { emoji: '👋' } },
      ],
      edges: [{ id: 'e1', source: 't', sourceHandle: 'next', target: 's', targetHandle: 'in' }],
      notes: [{ id: 'n1', position: { x: 0, y: 200 }, text: 'hello' }],
      viewport: { x: 1, y: 2, zoom: 1.5 },
    };
    const res = await alice.api.patch(`/api/flows/${cmdId}`, { graph, name: 'Renamed', description: 'desc', enabled: false });
    assert.equal(res.status, 200);
    assert.equal(res.body.kind, 'event');
    assert.equal(res.body.triggerType, 'trigger.message_create');
    assert.equal(res.body.nodeCount, 3);
    assert.equal(res.body.name, 'Renamed');
    assert.equal(res.body.description, 'desc');
    assert.equal(res.body.enabled, false);
    const got = await alice.api.get(`/api/flows/${cmdId}`);
    assert.deepEqual(got.body.graph, graph);
    assert.equal(got.body.warnings, undefined);
  });

  test('list summaries (no graph) + flowCount on bot', async () => {
    const list = await alice.api.get(`/api/bots/${botId}/flows`);
    assert.equal(list.body.length, 3);
    assert.ok(list.body.every((f: any) => !('graph' in f)));
    assert.equal((await alice.api.get(`/api/bots/${botId}`)).body.flowCount, 3);
  });

  test('duplicate creates a disabled copy', async () => {
    const res = await alice.api.post(`/api/flows/${cmdId}/duplicate`);
    assert.equal(res.status, 201);
    assert.equal(res.body.name, 'Renamed (copy)');
    assert.equal(res.body.enabled, false);
    assert.notEqual(res.body.id, cmdId);
    assert.equal(res.body.nodeCount, 3);
  });

  test('ownership isolation on flows', async () => {
    assert.equal((await bob.api.get(`/api/flows/${cmdId}`)).status, 404);
    assert.equal((await bob.api.patch(`/api/flows/${cmdId}`, { name: 'x' })).status, 404);
    assert.equal((await bob.api.post(`/api/flows/${cmdId}/duplicate`)).status, 404);
    assert.equal((await bob.api.del(`/api/flows/${cmdId}`)).status, 404);
    assert.equal((await bob.api.post(`/api/bots/${botId}/flows`, { name: 'x' })).status, 404);
  });

  test('delete', async () => {
    assert.deepEqual((await alice.api.del(`/api/flows/${cmdId}`)).body, { ok: true });
    assert.equal((await alice.api.get(`/api/flows/${cmdId}`)).status, 404);
  });
});

describe('bot database', () => {
  let ctx: TestCtx;
  let alice: Awaited<ReturnType<typeof registerUser>>;
  let bob: Awaited<ReturnType<typeof registerUser>>;
  let botId: string;
  before(async () => {
    ctx = await createTestApp();
    alice = await registerUser(ctx.app, 'alice');
    bob = await registerUser(ctx.app, 'bob');
    botId = (await alice.api.post('/api/bots', { name: 'B' })).body.id;
  });
  after(() => ctx.close());

  test('PUT upserts and returns KvEntry', async () => {
    const a = await alice.api.put(`/api/bots/${botId}/data`, { scope: 'global', scopeId: 'ignored', key: 'counter', value: 1 });
    assert.equal(a.status, 200);
    assert.equal(a.body.scope, 'global');
    assert.equal(a.body.scopeId, '');
    assert.equal(a.body.value, 1);
    assert.equal(typeof a.body.id, 'number');
    assert.match(a.body.updatedAt, /^\d{4}-\d\d-\d\dT/);
    const b = await alice.api.put(`/api/bots/${botId}/data`, { scope: 'global', scopeId: '', key: 'counter', value: { n: 2, tags: ['x'] } });
    assert.equal(b.body.id, a.body.id);
    assert.deepEqual(b.body.value, { n: 2, tags: ['x'] });

    await alice.api.put(`/api/bots/${botId}/data`, { scope: 'user', scopeId: '111', key: 'xp', value: 50 });
    await alice.api.put(`/api/bots/${botId}/data`, { scope: 'member', scopeId: '222:111', key: 'warnings', value: 3 });
    await alice.api.put(`/api/bots/${botId}/data`, { scope: 'user', scopeId: '333', key: 'xp', value: 'text value' });

    const noScopeId = await alice.api.put(`/api/bots/${botId}/data`, { scope: 'user', scopeId: '', key: 'xp', value: 1 });
    assert.equal(noScopeId.status, 400);
    const noValue = await alice.api.put(`/api/bots/${botId}/data`, { scope: 'global', key: 'k' });
    assert.equal(noValue.status, 400);
    const badScope = await alice.api.put(`/api/bots/${botId}/data`, { scope: 'planet', scopeId: '', key: 'k', value: 1 });
    assert.equal(badScope.status, 400);
  });

  test('list filters by scope, searches key/scope_id, paginates', async () => {
    const all = await alice.api.get(`/api/bots/${botId}/data`);
    assert.equal(all.body.total, 4);
    assert.equal(all.body.entries.length, 4);

    const users = await alice.api.get(`/api/bots/${botId}/data?scope=user`);
    assert.equal(users.body.total, 2);
    assert.ok(users.body.entries.every((e: any) => e.scope === 'user'));

    const q = await alice.api.get(`/api/bots/${botId}/data?q=222`);
    assert.equal(q.body.total, 1);
    assert.equal(q.body.entries[0].key, 'warnings');
    const qk = await alice.api.get(`/api/bots/${botId}/data?q=XP`);
    assert.equal(qk.body.total, 2);

    const page = await alice.api.get(`/api/bots/${botId}/data?limit=3&offset=3`);
    assert.equal(page.body.total, 4);
    assert.equal(page.body.entries.length, 1);

    const pct = await alice.api.get(`/api/bots/${botId}/data?q=%25`);
    assert.equal(pct.body.total, 0, 'LIKE wildcards are escaped');
  });

  test('ownership + delete one + clear', async () => {
    const all = await alice.api.get(`/api/bots/${botId}/data`);
    const id = all.body.entries[0].id;
    assert.equal((await bob.api.del(`/api/bots/${botId}/data/${id}`)).status, 404);
    assert.equal((await bob.api.put(`/api/bots/${botId}/data`, { scope: 'global', key: 'x', value: 1 })).status, 404);
    assert.deepEqual((await alice.api.del(`/api/bots/${botId}/data/${id}`)).body, { ok: true });
    assert.equal((await alice.api.del(`/api/bots/${botId}/data/${id}`)).status, 404);
    assert.equal((await alice.api.get(`/api/bots/${botId}/data`)).body.total, 3);
    assert.deepEqual((await alice.api.del(`/api/bots/${botId}/data`)).body, { ok: true });
    assert.equal((await alice.api.get(`/api/bots/${botId}/data`)).body.total, 0);
  });
});
