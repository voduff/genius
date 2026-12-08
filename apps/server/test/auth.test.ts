import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { client, createTestApp, registerUser, type TestCtx } from './helpers';

describe('auth', () => {
  let ctx: TestCtx;
  before(async () => {
    ctx = await createTestApp();
  });
  after(() => ctx.close());

  test('register sets an httpOnly session cookie and returns the user', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'Alice@Example.com', username: 'alice', password: 'password123' },
    });
    assert.equal(res.statusCode, 201);
    const body = JSON.parse(res.body);
    assert.equal(body.user.email, 'alice@example.com');
    assert.equal(body.user.username, 'alice');
    assert.equal(body.user.avatarUrl, null);
    assert.ok(!('password_hash' in body.user) && !('passwordHash' in body.user));
    const cookie = String(res.headers['set-cookie']);
    assert.match(cookie, /^genius_session=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Max-Age=2592000/);
    assert.doesNotMatch(cookie, /Secure/);
  });

  test('validation errors → 400 with fields', async () => {
    const res = await client(ctx.app).post('/api/auth/register', { email: 'nope', username: 'a', password: 'short' });
    assert.equal(res.status, 400);
    assert.equal(typeof res.body.error, 'string');
    assert.ok(res.body.fields.email);
    assert.ok(res.body.fields.username);
    assert.ok(res.body.fields.password);
  });

  test('duplicate email / username → 409', async () => {
    const api = client(ctx.app);
    const dupEmail = await api.post('/api/auth/register', { email: 'alice@example.com', username: 'alice2', password: 'password123' });
    assert.equal(dupEmail.status, 409);
    assert.ok(dupEmail.body.fields.email);
    const dupName = await api.post('/api/auth/register', { email: 'other@example.com', username: 'ALICE', password: 'password123' });
    assert.equal(dupName.status, 409);
    assert.ok(dupName.body.fields.username);
    // the seeded system user's name is reserved too
    const sys = await api.post('/api/auth/register', { email: 'g@example.com', username: 'genius', password: 'password123' });
    assert.equal(sys.status, 409);
  });

  test('login / me / logout', async () => {
    const anon = client(ctx.app);
    assert.equal((await anon.get('/api/auth/me')).status, 401);

    const bad = await anon.post('/api/auth/login', { email: 'alice@example.com', password: 'wrongpassword' });
    assert.equal(bad.status, 401);
    assert.equal(bad.body.error, 'Invalid email or password');
    const unknown = await anon.post('/api/auth/login', { email: 'ghost@example.com', password: 'password123' });
    assert.equal(unknown.status, 401);

    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'ALICE@example.com', password: 'password123' } });
    assert.equal(res.statusCode, 200);
    const cookie = String(res.headers['set-cookie']).split(';')[0];
    const me = await client(ctx.app, cookie).get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.user.username, 'alice');

    const out = await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie }, payload: {} });
    assert.equal(out.statusCode, 200);
    assert.deepEqual(JSON.parse(out.body), { ok: true });
    assert.match(String(out.headers['set-cookie']), /genius_session=;/);
  });

  test('garbage cookie is treated as anonymous', async () => {
    const res = await client(ctx.app, 'genius_session=not-a-jwt').get('/api/auth/me');
    assert.equal(res.status, 401);
  });

  test('PATCH /me updates profile and password', async () => {
    const { api } = await registerUser(ctx.app, 'bob');
    const upd = await api.patch('/api/auth/me', { username: 'bobby', avatarUrl: 'https://example.com/a.png' });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.user.username, 'bobby');
    assert.equal(upd.body.user.avatarUrl, 'https://example.com/a.png');

    const taken = await api.patch('/api/auth/me', { username: 'alice' });
    assert.equal(taken.status, 409);

    const noCurrent = await api.patch('/api/auth/me', { newPassword: 'newpassword1' });
    assert.equal(noCurrent.status, 400);
    assert.ok(noCurrent.body.fields.currentPassword);
    const wrong = await api.patch('/api/auth/me', { currentPassword: 'nope', newPassword: 'newpassword1' });
    assert.equal(wrong.status, 400);
    const ok = await api.patch('/api/auth/me', { currentPassword: 'password123', newPassword: 'newpassword1' });
    assert.equal(ok.status, 200);
    const login = await client(ctx.app).post('/api/auth/login', { email: 'bob@example.com', password: 'newpassword1' });
    assert.equal(login.status, 200);

    const clear = await api.patch('/api/auth/me', { avatarUrl: null });
    assert.equal(clear.body.user.avatarUrl, null);
  });

  test('unknown /api route → JSON 404', async () => {
    const res = await client(ctx.app).get('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'Not found' });
  });

  test('protected routes require auth', async () => {
    const anon = client(ctx.app);
    for (const url of ['/api/bots', '/api/overview', '/api/marketplace/mine']) {
      const r = await anon.get(url);
      assert.equal(r.status, 401, url);
      assert.equal(typeof r.body.error, 'string');
    }
  });
});

describe('auth rate limit', () => {
  let ctx: TestCtx;
  before(async () => {
    ctx = await createTestApp({ config: { authRateLimit: 3 } });
  });
  after(() => ctx.close());

  test('too many login attempts → 429', async () => {
    const api = client(ctx.app);
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await api.post('/api/auth/login', { email: 'x@example.com', password: 'whatever1' })).status);
    assert.deepEqual(statuses.slice(0, 3), [401, 401, 401]);
    assert.equal(statuses[4], 429);
    const r = await api.post('/api/auth/login', { email: 'x@example.com', password: 'whatever1' });
    assert.equal(typeof r.body.error, 'string');
  });
});
