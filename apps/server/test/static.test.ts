import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTestApp, type TestCtx } from './helpers';

describe('production mode', () => {
  let ctx: TestCtx;
  let web: string;
  before(async () => {
    web = mkdtempSync(path.join(tmpdir(), 'genius-web-'));
    mkdirSync(path.join(web, 'assets'));
    writeFileSync(path.join(web, 'index.html'), '<!doctype html><div id="root"></div>');
    writeFileSync(path.join(web, 'assets', 'app.js'), 'console.log(1)');
    ctx = await createTestApp({
      config: { production: true, cookieSecure: true, webDist: web },
      setup: (app) =>
        app.get('/api/boom', async () => {
          throw new Error('secret internals');
        }),
    });
  });
  after(async () => {
    await ctx.close();
    rmSync(web, { recursive: true, force: true });
  });

  test('serves the SPA with index.html fallback', async () => {
    const root = await ctx.app.inject({ url: '/' });
    assert.equal(root.statusCode, 200);
    assert.match(root.body, /id="root"/);
    const asset = await ctx.app.inject({ url: '/assets/app.js' });
    assert.equal(asset.body, 'console.log(1)');
    const deep = await ctx.app.inject({ url: '/bots/abc/flows/xyz' });
    assert.equal(deep.statusCode, 200);
    assert.match(String(deep.headers['content-type']), /text\/html/);
  });

  test('API 404s stay JSON; 500s do not leak details', async () => {
    const nf = await ctx.app.inject({ url: '/api/unknown' });
    assert.equal(nf.statusCode, 404);
    assert.deepEqual(JSON.parse(nf.body), { error: 'Not found' });
    const boom = await ctx.app.inject({ url: '/api/boom' });
    assert.equal(boom.statusCode, 500);
    assert.deepEqual(JSON.parse(boom.body), { error: 'Internal server error' });
  });

  test('session cookie is Secure', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'p@example.com', username: 'prod', password: 'password123' },
    });
    assert.match(String(res.headers['set-cookie']), /Secure/);
  });
});
