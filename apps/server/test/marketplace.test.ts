import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { client, createTestApp, registerUser, type TestCtx } from './helpers';
import { SEED_LISTINGS } from '../src/seed/marketplace';
import { normalizeTags } from '../src/services/marketplace';

const graph = {
  nodes: [
    { id: 't', type: 'trigger.slash_command', position: { x: 0, y: 0 }, data: { name: 'hello', description: 'Say hello' } },
    { id: 's', type: 'action.send_message', position: { x: 300, y: 0 }, data: { target: 'channel', channel: '123456789012345678', content: 'hi' } },
    { id: 'r', type: 'action.add_role', position: { x: 600, y: 0 }, data: { user: '{user.id}', role: '876543210987654321' } },
  ],
  edges: [
    { id: 'e1', source: 't', sourceHandle: 'next', target: 's', targetHandle: 'in' },
    { id: 'e2', source: 's', sourceHandle: 'next', target: 'r', targetHandle: 'in' },
  ],
  viewport: { x: 10, y: 10, zoom: 2 },
};

describe('marketplace', () => {
  let ctx: TestCtx;
  let alice: Awaited<ReturnType<typeof registerUser>>;
  let bob: Awaited<ReturnType<typeof registerUser>>;
  let aliceBot: string;
  let bobBot: string;
  let flowId: string;
  let itemId: string;

  before(async () => {
    ctx = await createTestApp();
    alice = await registerUser(ctx.app, 'alice');
    bob = await registerUser(ctx.app, 'bob');
    aliceBot = (await alice.api.post('/api/bots', { name: 'A' })).body.id;
    bobBot = (await bob.api.post('/api/bots', { name: 'B' })).body.id;
    flowId = (await alice.api.post(`/api/bots/${aliceBot}/flows`, { name: 'Hello', graph })).body.id;
  });
  after(() => ctx.close());

  test('seeded listings are publicly browsable', async () => {
    const anon = client(ctx.app);
    const res = await anon.get('/api/marketplace');
    assert.equal(res.status, 200);
    assert.equal(res.body.total, SEED_LISTINGS.length);
    const ping = res.body.items.find((i: any) => i.name === '/ping');
    assert.ok(ping);
    assert.equal(ping.author.username, 'genius');
    assert.equal(ping.kind, 'command');
    assert.equal(ping.triggerType, 'trigger.slash_command');
    assert.deepEqual(ping.blockTypes, ['trigger.slash_command', 'action.send_message']);
    assert.equal(ping.likedByMe, false);
    assert.ok(!('graph' in ping) && !('readme' in ping));

    const detail = await anon.get(`/api/marketplace/${ping.id}`);
    assert.equal(detail.status, 200);
    assert.match(detail.body.readme, /# \/ping/);
    assert.equal(detail.body.graph.nodes.length, 2);

    const tags = await anon.get('/api/marketplace/tags');
    assert.ok(tags.body.some((t: any) => t.tag === 'fun' && t.count >= 2));

    const events = await anon.get('/api/marketplace?kind=event');
    assert.ok(events.body.items.length >= 1 && events.body.items.every((i: any) => i.kind === 'event'));

    // seeds only use blocks that exist in the catalog
    const { getBlock } = await import('@genius/shared');
    for (const l of SEED_LISTINGS) for (const n of l.graph.nodes) assert.ok(getBlock(n.type), `${l.name}: ${n.type}`);
  });

  test('tag normalization', () => {
    assert.deepEqual(normalizeTags(['  Fun ', 'fun', '#Moderation', 'Two Words', 'x'.repeat(40), 'a', 'b']), [
      'fun',
      'moderation',
      'two-words',
      'x'.repeat(24),
      'a',
    ]);
  });

  test('publish requires auth and flow ownership', async () => {
    assert.equal((await client(ctx.app).post('/api/marketplace', { flowId, name: 'x', description: '', tags: [] })).status, 401);
    const notMine = await bob.api.post('/api/marketplace', { flowId, name: 'x', description: '', tags: [] });
    assert.equal(notMine.status, 404);
    const empty = (await alice.api.post(`/api/bots/${aliceBot}/flows`, { name: 'Empty' })).body.id;
    const emptyRes = await alice.api.post('/api/marketplace', { flowId: empty, name: 'x', description: '', tags: [] });
    assert.equal(emptyRes.status, 400);
  });

  test('publish snapshots the graph', async () => {
    const res = await alice.api.post('/api/marketplace', {
      flowId,
      name: 'Hello World',
      description: 'Greets people and hands out a role',
      readme: '# Hello',
      tags: ['Greeting', ' Roles ', 'greeting', 'a', 'b', 'c', 'd'],
    });
    assert.equal(res.status, 201);
    const it = res.body;
    itemId = it.id;
    assert.equal(it.author.username, 'alice');
    assert.deepEqual(it.tags, ['greeting', 'roles', 'a', 'b', 'c']);
    assert.equal(it.version, 1);
    assert.equal(it.installs, 0);
    assert.equal(it.likes, 0);
    assert.equal(it.nodeCount, 3);
    assert.equal(it.kind, 'command');
    assert.deepEqual(it.blockTypes, ['trigger.slash_command', 'action.send_message', 'action.add_role']);
    assert.equal(it.readme, '# Hello');
    // server-specific IDs are blanked, templates kept, viewport dropped
    const s = it.graph.nodes.find((n: any) => n.id === 's');
    const r = it.graph.nodes.find((n: any) => n.id === 'r');
    assert.equal(s.data.channel, '');
    assert.equal(r.data.role, '');
    assert.equal(r.data.user, '{user.id}');
    assert.equal(it.graph.viewport, undefined);
    // source flow is linked
    assert.equal((await alice.api.get(`/api/flows/${flowId}`)).body.marketplaceItemId, itemId);

    const mine = await alice.api.get('/api/marketplace/mine');
    assert.deepEqual(mine.body.map((i: any) => i.id), [itemId]);
    assert.deepEqual((await bob.api.get('/api/marketplace/mine')).body, []);
  });

  test('search by q over name/description/tags, tag filter, sort', async () => {
    const byName = await client(ctx.app).get('/api/marketplace?q=hello%20world');
    assert.deepEqual(byName.body.items.map((i: any) => i.id), [itemId]);
    const byDesc = await client(ctx.app).get('/api/marketplace?q=HANDS%20OUT');
    assert.deepEqual(byDesc.body.items.map((i: any) => i.id), [itemId]);
    const byTag = await client(ctx.app).get('/api/marketplace?q=greeting');
    assert.ok(byTag.body.items.some((i: any) => i.id === itemId));
    const tagFilter = await client(ctx.app).get('/api/marketplace?tag=Greeting');
    assert.deepEqual(tagFilter.body.items.map((i: any) => i.id), [itemId]);
    assert.equal(tagFilter.body.total, 1);
    const newest = await client(ctx.app).get('/api/marketplace?sort=new&limit=1');
    assert.equal(newest.body.items[0].id, itemId);
    assert.equal(newest.body.items.length, 1);
    assert.equal(newest.body.total, SEED_LISTINGS.length + 1);
    assert.equal((await client(ctx.app).get('/api/marketplace?sort=bogus')).status, 400);
  });

  test('likes toggle and likedByMe per viewer', async () => {
    assert.equal((await client(ctx.app).post(`/api/marketplace/${itemId}/like`)).status, 401);
    const l1 = await bob.api.post(`/api/marketplace/${itemId}/like`);
    assert.deepEqual(l1.body, { liked: true, likes: 1 });
    const l2 = await alice.api.post(`/api/marketplace/${itemId}/like`);
    assert.deepEqual(l2.body, { liked: true, likes: 2 });
    assert.equal((await bob.api.get(`/api/marketplace/${itemId}`)).body.likedByMe, true);
    assert.equal((await client(ctx.app).get(`/api/marketplace/${itemId}`)).body.likedByMe, false);
    const l3 = await bob.api.post(`/api/marketplace/${itemId}/like`);
    assert.deepEqual(l3.body, { liked: false, likes: 1 });
    const list = await bob.api.get('/api/marketplace?q=hello%20world');
    assert.equal(list.body.items[0].likedByMe, false);
    assert.equal(list.body.items[0].likes, 1);
    // popular sort: liked item first
    const popular = await client(ctx.app).get('/api/marketplace?sort=popular&limit=1');
    assert.equal(popular.body.items[0].id, itemId);
  });

  test('install copies the graph into a new flow in the target bot', async () => {
    assert.equal((await bob.api.post(`/api/marketplace/${itemId}/install`, { botId: aliceBot })).status, 404, "can't install into others' bots");
    assert.equal((await client(ctx.app).post(`/api/marketplace/${itemId}/install`, { botId: bobBot })).status, 401);
    const res = await bob.api.post(`/api/marketplace/${itemId}/install`, { botId: bobBot });
    assert.equal(res.status, 201);
    assert.equal(res.body.botId, bobBot);
    assert.equal(res.body.name, 'Hello World');
    assert.equal(res.body.marketplaceItemId, itemId);
    assert.equal(res.body.kind, 'command');
    assert.equal(res.body.nodeCount, 3);
    assert.equal(res.body.graph.nodes.length, 3);
    assert.equal((await bob.api.get(`/api/marketplace/${itemId}`)).body.installs, 1);
    // install a seed too
    const seed = (await bob.api.get('/api/marketplace?q=cat-fact')).body.items[0];
    const s = await bob.api.post(`/api/marketplace/${seed.id}/install`, { botId: bobBot });
    assert.equal(s.body.triggerType, 'trigger.slash_command');
    assert.equal((await bob.api.get(`/api/bots/${bobBot}/flows`)).body.length, 2);
  });

  test('update: author only; flowId re-snapshots and bumps version', async () => {
    assert.equal((await bob.api.patch(`/api/marketplace/${itemId}`, { name: 'hijack' })).status, 403);
    const meta = await alice.api.patch(`/api/marketplace/${itemId}`, { name: 'Hello v2', tags: ['New Tag'], readme: 'updated' });
    assert.equal(meta.status, 200);
    assert.equal(meta.body.name, 'Hello v2');
    assert.deepEqual(meta.body.tags, ['new-tag']);
    assert.equal(meta.body.version, 1);

    await alice.api.patch(`/api/flows/${flowId}`, {
      graph: { nodes: [{ id: 't', type: 'trigger.message_create', position: { x: 0, y: 0 }, data: {} }], edges: [] },
    });
    const re = await alice.api.patch(`/api/marketplace/${itemId}`, { flowId });
    assert.equal(re.body.version, 2);
    assert.equal(re.body.kind, 'event');
    assert.equal(re.body.nodeCount, 1);
    assert.deepEqual(re.body.blockTypes, ['trigger.message_create']);
    assert.equal(re.body.installs, 1, 'counts survive re-snapshot');

    const bobFlow = (await bob.api.get(`/api/bots/${bobBot}/flows`)).body[0].id;
    assert.equal((await alice.api.patch(`/api/marketplace/${itemId}`, { flowId: bobFlow })).status, 404);
  });

  test('overview counts', async () => {
    const o = await alice.api.get('/api/overview');
    assert.equal(o.status, 200);
    assert.deepEqual(o.body, {
      bots: 1,
      botsRunning: 0,
      flows: 2,
      executions24h: 0,
      errors24h: 0,
      published: 1,
      installsReceived: 1,
    });
    const b = await bob.api.get('/api/overview');
    assert.equal(b.body.published, 0);
    assert.equal(b.body.flows, 2);
  });

  test('delete: author only; installed flows are unlinked', async () => {
    assert.equal((await bob.api.del(`/api/marketplace/${itemId}`)).status, 403);
    assert.deepEqual((await alice.api.del(`/api/marketplace/${itemId}`)).body, { ok: true });
    assert.equal((await client(ctx.app).get(`/api/marketplace/${itemId}`)).status, 404);
    const flows = (await bob.api.get(`/api/bots/${bobBot}/flows`)).body;
    assert.ok(flows.every((f: any) => f.marketplaceItemId !== itemId));
    assert.equal(flows.length, 2, 'installed flows remain');
  });
});
