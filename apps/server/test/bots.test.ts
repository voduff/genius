import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_USER_ID, createTestApp, GUILD_ID, registerUser, type TestCtx } from './helpers';

describe('bots', () => {
  let ctx: TestCtx;
  let alice: Awaited<ReturnType<typeof registerUser>>;
  let bob: Awaited<ReturnType<typeof registerUser>>;
  before(async () => {
    ctx = await createTestApp();
    alice = await registerUser(ctx.app, 'alice');
    bob = await registerUser(ctx.app, 'bob');
  });
  after(() => ctx.close());

  let botId: string;

  test('create without token', async () => {
    const res = await alice.api.post('/api/bots', { name: 'My Bot' });
    assert.equal(res.status, 201);
    const b = res.body;
    botId = b.id;
    assert.equal(b.name, 'My Bot');
    assert.equal(b.hasToken, false);
    assert.equal(b.status, 'stopped');
    assert.equal(b.statusMessage, null);
    assert.deepEqual(b.presence, { status: 'online', activityType: null, activityText: '' });
    assert.equal(b.autoRestart, true);
    assert.equal(b.autoStart, false);
    assert.equal(b.flowCount, 0);
    assert.equal(b.applicationId, null);
    assert.ok(!('token' in b) && !('token_enc' in b));
  });

  test('create with valid token stores Discord identity, never returns token', async () => {
    const res = await alice.api.post('/api/bots', { name: 'Tokened', token: 'valid.token.abc' });
    assert.equal(res.status, 201);
    assert.equal(res.body.hasToken, true);
    assert.equal(res.body.applicationId, BOT_USER_ID);
    assert.equal(res.body.discordUsername, 'TestBot');
    assert.equal(res.body.avatarUrl, `https://cdn.discordapp.com/avatars/${BOT_USER_ID}/abc123.png`);
    assert.ok(!JSON.stringify(res.body).includes('valid.token.abc'));
    const call = ctx.discord.calls.find((c) => c.url.endsWith('/users/@me'));
    assert.equal(call?.auth, 'Bot valid.token.abc');
    // stored encrypted
    const row = ctx.app.db.prepare('SELECT token_enc FROM bots WHERE id = ?').get(res.body.id) as { token_enc: string };
    assert.ok(row.token_enc.startsWith('v1:') && !row.token_enc.includes('valid.token'));
    assert.equal(ctx.app.box.decrypt(row.token_enc), 'valid.token.abc');
  });

  test('invalid token → 400 with fields.token; network failure → 400 with message', async () => {
    const bad = await alice.api.post('/api/bots', { name: 'X', token: 'invalid.token' });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.fields.token);
    const net = await alice.api.patch(`/api/bots/${botId}`, { token: 'netfail.token' });
    assert.equal(net.status, 400);
    assert.match(net.body.error, /reach Discord/);
    assert.ok(net.body.fields.token);
  });

  test('list / get / patch', async () => {
    const list = await alice.api.get('/api/bots');
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 2);

    const upd = await alice.api.patch(`/api/bots/${botId}`, {
      name: 'Renamed',
      token: 'valid.second',
      presence: { status: 'dnd', activityType: 'Watching', activityText: 'you' },
      autoRestart: false,
      autoStart: true,
      devGuildId: GUILD_ID,
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.name, 'Renamed');
    assert.equal(upd.body.hasToken, true);
    assert.deepEqual(upd.body.presence, { status: 'dnd', activityType: 'Watching', activityText: 'you' });
    assert.equal(upd.body.autoRestart, false);
    assert.equal(upd.body.autoStart, true);
    assert.equal(upd.body.devGuildId, GUILD_ID);

    const badPresence = await alice.api.patch(`/api/bots/${botId}`, { presence: { status: 'busy' } });
    assert.equal(badPresence.status, 400);
    assert.ok(Object.keys(badPresence.body.fields).some((k) => k.startsWith('presence')));

    const cleared = await alice.api.patch(`/api/bots/${botId}`, { token: '', devGuildId: null });
    assert.equal(cleared.body.hasToken, false);
    assert.equal(cleared.body.applicationId, null);
    assert.equal(cleared.body.devGuildId, null);

    const got = await alice.api.get(`/api/bots/${botId}`);
    assert.equal(got.body.name, 'Renamed');
  });

  test('starting without a token → 400', async () => {
    const res = await alice.api.post(`/api/bots/${botId}/start`);
    assert.equal(res.status, 400);
    assert.match(res.body.error, /token/i);
  });

  test('ownership isolation: other users get 404', async () => {
    assert.equal((await bob.api.get('/api/bots')).body.length, 0);
    for (const [m, url, body] of [
      ['get', `/api/bots/${botId}`],
      ['patch', `/api/bots/${botId}`, { name: 'pwned' }],
      ['post', `/api/bots/${botId}/start`],
      ['post', `/api/bots/${botId}/stop`],
      ['get', `/api/bots/${botId}/stats`],
      ['get', `/api/bots/${botId}/logs`],
      ['get', `/api/bots/${botId}/events`],
      ['get', `/api/bots/${botId}/flows`],
      ['get', `/api/bots/${botId}/data`],
      ['get', `/api/bots/${botId}/discord/guilds`],
      ['del', `/api/bots/${botId}`],
    ] as const) {
      const res = await (bob.api as any)[m](url, body ?? {});
      assert.equal(res.status, 404, `${m} ${url}`);
    }
    assert.equal((await alice.api.get(`/api/bots/${botId}`)).body.name, 'Renamed');
  });

  test('discord lookups: [] without token, mapped DTOs with token, cached', async () => {
    assert.deepEqual((await alice.api.get(`/api/bots/${botId}/discord/guilds`)).body, []);
    assert.deepEqual((await alice.api.get(`/api/bots/${botId}/discord/guilds/${GUILD_ID}/channels`)).body, []);

    const tokened = (await alice.api.get('/api/bots')).body.find((b: any) => b.hasToken);
    const guilds = await alice.api.get(`/api/bots/${tokened.id}/discord/guilds`);
    assert.deepEqual(guilds.body, [{ id: GUILD_ID, name: 'Test Server', iconUrl: null }]);

    const channels = await alice.api.get(`/api/bots/${tokened.id}/discord/guilds/${GUILD_ID}/channels`);
    assert.deepEqual(
      channels.body.map((c: any) => [c.name, c.type, c.parentId, c.position]),
      [
        ['Text Channels', 'GuildCategory', null, 0],
        ['general', 'GuildText', '1', 1],
        ['voice', 'GuildVoice', '1', 2],
      ],
    );

    const roles = await alice.api.get(`/api/bots/${tokened.id}/discord/guilds/${GUILD_ID}/roles`);
    assert.deepEqual(roles.body, [
      { id: '10', name: 'Mod', color: '#ff0000', position: 2, managed: false },
      { id: '11', name: 'TestBot', color: '#99aab5', position: 1, managed: true },
    ]);

    const before = ctx.discord.calls.length;
    await alice.api.get(`/api/bots/${tokened.id}/discord/guilds`);
    assert.equal(ctx.discord.calls.length, before, 'second lookup served from cache');
  });

  test('stats/logs for a stopped bot', async () => {
    const stats = await alice.api.get(`/api/bots/${botId}/stats`);
    assert.equal(stats.status, 200);
    assert.equal(stats.body.status, 'stopped');
    assert.equal(stats.body.uptimeMs, 0);
    assert.equal(stats.body.memoryMb, null);
    const logs = await alice.api.get(`/api/bots/${botId}/logs?limit=10`);
    assert.deepEqual(logs.body, []);
    assert.equal((await alice.api.get(`/api/bots/${botId}/logs?limit=0`)).status, 400);
  });

  test('delete removes the bot and its data', async () => {
    ctx.app.db.prepare(`INSERT INTO bot_kv (bot_id, scope, scope_id, key, value) VALUES (?, 'global', '', 'k', '1')`).run(botId);
    const res = await alice.api.del(`/api/bots/${botId}`);
    assert.deepEqual(res.body, { ok: true });
    assert.equal((await alice.api.get(`/api/bots/${botId}`)).status, 404);
    const n = ctx.app.db.prepare('SELECT COUNT(*) AS n FROM bot_kv WHERE bot_id = ?').get(botId) as { n: number };
    assert.equal(n.n, 0);
  });
});
