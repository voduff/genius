import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KvStore } from '../src/services/kv';
import { chain, graph, makeServices, runGraph } from './helpers';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genius-kv-'));
const kv = new KvStore(path.join(dir, 'test.db'), 'bot1');
const other = new KvStore(path.join(dir, 'test.db'), 'bot2');
after(() => {
  kv.close();
  other.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const G = '200000000000000001';
const scopeFor = (userId: string) => ({ user: { id: userId }, guild: { id: G }, channel: { id: 'c1' } });

test('get/set/delete/has with scopes and defaults', async () => {
  const services = makeServices({ kv });
  const res = await runGraph(
    chain(
      ['g0', 'db.get', { scope: 'member', key: 'xp', default: '0', outputVar: 'before' }],
      ['s', 'db.set', { scope: 'member', key: 'xp', value: '{option.amount}' }],
      ['s2', 'db.set', { scope: 'guild', key: 'config', value: '{"prefix": "!"}' }],
      ['s3', 'db.set', { scope: 'global', key: 'name', value: 'hello' }],
      ['g1', 'db.get', { scope: 'member', key: 'xp', outputVar: 'after' }],
      ['g2', 'db.get', { scope: 'guild', key: 'config', outputVar: 'config' }],
    ),
    { services, scope: { ...scopeFor('u1'), option: { amount: 25 } } },
  );
  assert.equal(res.ok, true, res.error?.message);
  const g = graph(
    [
      ['h', 'db.has', { scope: 'global', key: 'name' }],
      ['yes', 'data.set_variable', { outputVar: 'has', value: 'yes' }],
      ['no', 'data.set_variable', { outputVar: 'has', value: 'no' }],
      ['d', 'db.delete', { scope: 'global', key: 'name' }],
      ['h2', 'db.has', { scope: 'global', key: 'name' }],
      ['no2', 'data.set_variable', { outputVar: 'has2', value: 'no' }],
    ],
    [['t', 'next', 'h'], ['h', 'true', 'yes'], ['h', 'false', 'no'], ['yes', 'next', 'd'], ['d', 'next', 'h2'], ['h2', 'false', 'no2']],
  );
  const res2 = await runGraph(g, { services, scope: scopeFor('u1') });
  assert.equal(res.vars.before, 0);
  assert.equal(res.vars.after, 25);
  assert.deepEqual(res.vars.config, { prefix: '!' });
  assert.equal(res2.vars.has, 'yes');
  assert.equal(res2.vars.has2, 'no');
  assert.equal(kv.get('member', `${G}:u1`, 'xp').value, 25);
  assert.equal(other.get('member', `${G}:u1`, 'xp').found, false, 'bots are isolated');
});

test('increment/decrement, lists, leaderboard, rank, list keys', async () => {
  const services = makeServices({ kv });
  for (const [user, amount] of [
    ['u1', 10],
    ['u2', 50],
    ['u3', 30],
    ['u2', 5],
  ] as const) {
    const r = await runGraph(chain(['i', 'db.increment', { scope: 'member', key: 'coins', amount, outputVar: 'total' }]), { services, scope: scopeFor(user) });
    assert.equal(r.ok, true, r.error?.message);
  }
  assert.equal(kv.get('member', `${G}:u2`, 'coins').value, 55);
  // other guild should not appear in this guild's leaderboard
  kv.set('member', `999:u9`, 'coins', 1000);

  const dec = await runGraph(chain(['d', 'db.decrement', { scope: 'member', key: 'coins', amount: 15, min: 0, outputVar: 'left' }]), { services, scope: scopeFor('u1') });
  assert.equal(dec.ok, false, 'cannot go below the minimum');
  assert.match(dec.error!.message, /below 0/);
  const dec2 = await runGraph(chain(['d', 'db.decrement', { scope: 'member', key: 'coins', amount: 4, outputVar: 'left' }]), { services, scope: scopeFor('u1') });
  assert.equal(dec2.vars.left, 6);

  const lb = await runGraph(chain(['l', 'db.leaderboard', { scope: 'member', key: 'coins', limit: 2 }], ['r', 'db.rank', { scope: 'member', key: 'coins', user: 'u3' }]), {
    services,
    scope: scopeFor('u1'),
  });
  assert.equal(lb.ok, true, lb.error?.message);
  assert.deepEqual(lb.vars.leaderboard, [
    { rank: 1, id: 'u2', value: 55, mention: '<@u2>' },
    { rank: 2, id: 'u3', value: 30, mention: '<@u3>' },
  ]);
  assert.deepEqual(lb.vars.rank, { rank: 2, value: 30, total: 3 });

  const lists = await runGraph(
    chain(
      ['p1', 'db.push', { scope: 'user', key: 'warns', value: 'spam' }],
      ['p2', 'db.push', { scope: 'user', key: 'warns', value: 'spam', unique: true }],
      ['p3', 'db.push', { scope: 'user', key: 'warns', value: 'caps', maxLength: 2 }],
      ['p4', 'db.push', { scope: 'user', key: 'warns', value: 'links', maxLength: 2, outputVar: 'warns' }],
      ['rm', 'db.remove_from_list', { scope: 'user', key: 'warns', mode: 'value', value: 'caps', outputVar: 'afterRemove' }],
      ['k', 'db.list_keys', { scope: 'user', prefix: 'w' }],
    ),
    { services, scope: scopeFor('u7') },
  );
  assert.equal(lists.ok, true, lists.error?.message);
  assert.deepEqual(lists.vars.warns, ['caps', 'links']);
  assert.deepEqual(lists.vars.afterRemove, ['links']);
  assert.deepEqual(lists.vars.keys, [{ key: 'warns', value: ['links'] }]);
});

test('scope errors and scope overrides', async () => {
  const services = makeServices({ kv });
  const dm = await runGraph(chain(['g', 'db.get', { scope: 'guild', key: 'x' }]), { services, scope: { user: { id: 'u1' } } });
  assert.equal(dm.ok, false);
  assert.match(dm.error!.message, /needs a server/);
  const ov = await runGraph(chain(['s', 'db.set', { scope: 'member', scopeId: '<@300000000000000003>', key: 'note', value: 'hi' }]), { services, scope: scopeFor('u1') });
  assert.equal(ov.ok, true, ov.error?.message);
  assert.equal(kv.get('member', `${G}:300000000000000003`, 'note').value, 'hi');
  const noKv = await runGraph(chain(['g', 'db.get', { scope: 'global', key: 'x' }]));
  assert.match(noKv.error!.message, /database is not available/);
});

test('cooldown uses the database', async () => {
  const services = makeServices({ kv });
  const g = graph(
    [
      ['cd', 'condition.cooldown', { name: 'daily', scope: 'user', duration: '1h' }],
      ['ok', 'data.set_variable', { outputVar: 'r', value: 'ready' }],
      ['wait', 'data.set_variable', { outputVar: 'r', value: 'cooldown {var.cooldown.remainingText}' }],
    ],
    [['t', 'next', 'cd'], ['cd', 'ready', 'ok'], ['cd', 'cooldown', 'wait']],
  );
  assert.equal((await runGraph(g, { services, scope: scopeFor('u5') })).vars.r, 'ready');
  const second = await runGraph(g, { services, scope: scopeFor('u5') });
  assert.match(String(second.vars.r), /^cooldown (59m|1h)/);
  assert.equal((await runGraph(g, { services, scope: scopeFor('u6') })).vars.r, 'ready', 'per user');
});

test('runtime meta table stores the commands hash', () => {
  kv.setMeta('commands', 'abc');
  assert.equal(kv.getMeta('commands'), 'abc');
  assert.equal(other.getMeta('commands'), null);
});
