import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LogEntry } from '@genius/shared';
import { BotRuntime } from '../src/bot';
import { RateLimitedLogger } from '../src/services/logger';
import { graph } from './helpers';

function runtime() {
  const logs: LogEntry[] = [];
  const rt = new BotRuntime(
    {
      botId: 'b',
      token: 'x',
      presence: { status: 'online', activityType: null, activityText: '' },
      devGuildId: null,
      dbPath: ':memory:',
      allowPrivateHttp: false,
      flows: [
        { id: 'f1', name: 'Welcome', enabled: true, graph: graph([['t', 'trigger.member_join', {}]], []) },
        { id: 'f2', name: 'Ping', enabled: true, graph: graph([['t', 'trigger.slash_command', { name: 'ping', description: 'p' }]], []) },
        { id: 'f3', name: 'Ping copy', enabled: true, graph: graph([['t', 'trigger.slash_command', { name: 'ping', description: 'p' }]], []) },
        { id: 'f4', name: 'Off', enabled: false, graph: graph([['t', 'trigger.ready', {}]], []) },
      ],
    },
    { log: (e) => logs.push(e), status: () => undefined },
  );
  return { rt, logs };
}

test('BotRuntime indexes triggers, routes commands and warns on duplicates', () => {
  const { rt, logs } = runtime();
  assert.equal(rt.triggersOf('trigger.member_join').length, 1);
  assert.equal(rt.triggersOf('trigger.ready').length, 0, 'disabled flows are not indexed');
  assert.equal(rt.commandRoutes.get('slash:ping')?.flow.id, 'f2');
  assert.ok(logs.some((l) => l.level === 'warn' && /Duplicate command/.test(l.message)));
  assert.equal(rt.resolveFlow('welcome')?.id, 'f1');
  assert.equal(rt.resolveFlow('f4')?.id, 'f4', 'disabled flows can still be called by Run Another Flow');
});

test('collectors: component waiters filter by message, custom id and user; timeouts resolve null', async () => {
  const { rt } = runtime();
  const ctl = new AbortController();
  const p = rt.waitForComponent({ messageId: 'm1', customIds: ['yes', 'no'], userId: 'u1', timeoutMs: 2000, signal: ctl.signal });
  const replies: unknown[] = [];
  assert.equal(rt.handleComponent({ message: { id: 'm2' }, customId: 'yes', user: { id: 'u1' } }), false, 'other message');
  assert.equal(rt.handleComponent({ message: { id: 'm1' }, customId: 'maybe', user: { id: 'u1' } }), false, 'other custom id');
  assert.equal(rt.handleComponent({ message: { id: 'm1' }, customId: 'yes', user: { id: 'u2' }, reply: async (r: unknown) => replies.push(r) }), true, 'other user is told off');
  assert.equal(replies.length, 1);
  const ix = { message: { id: 'm1' }, customId: 'no:1', user: { id: 'u1' } };
  assert.equal(rt.handleComponent(ix), true);
  assert.equal(await p, ix);

  const timeout = await rt.waitForMessage({ channelId: 'c1', userId: '', contains: '', timeoutMs: 20, signal: ctl.signal });
  assert.equal(timeout, null);
  const pm = rt.waitForMessage({ channelId: 'c1', userId: 'u1', contains: 'yes', timeoutMs: 2000, signal: ctl.signal });
  rt.handleMessage({ channelId: 'c1', author: { id: 'u1' }, content: 'no' });
  rt.handleMessage({ channelId: 'c1', author: { id: 'u1', bot: true }, content: 'yes' });
  const good = { channelId: 'c1', author: { id: 'u1' }, content: 'YES please' };
  rt.handleMessage(good);
  assert.equal(await pm, good);

  const pending = rt.waitForModal({ customId: 'x', userId: 'u1', timeoutMs: 5000, signal: ctl.signal });
  ctl.abort();
  await assert.rejects(pending, /cancelled/);
});

test('log rate limiter: burst then summary', async () => {
  const out: LogEntry[] = [];
  const logger = new RateLimitedLogger((e) => out.push(e), { burst: 5, windowMs: 50 });
  for (let i = 0; i < 20; i++) logger.log('info', `m${i}`);
  assert.equal(out.length, 5);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(out.length, 6);
  assert.match(out[5].message, /15 log messages suppressed/);
  logger.dispose();
});
