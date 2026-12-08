import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RuntimeFlow } from '@genius/shared';
import { chain, fakeInteraction, graph, makeServices, runGraph } from './helpers';
import { compareValues } from '../src/executors/logic';

test('set variable keeps raw types and typed conversions', async () => {
  const res = await runGraph(
    chain(
      ['a', 'data.set_variable', { outputVar: 'n', value: '{option.amount}' }],
      ['b', 'data.set_variable', { outputVar: 's', value: 'x{option.amount}' }],
      ['c', 'data.set_variable', { outputVar: 'j', value: '[1,2,3]', valueType: 'json' }],
      ['d', 'data.set_variable', { outputVar: 'num', value: '12.5', valueType: 'number' }],
      ['e', 'data.increment', { outputVar: 'counter', amount: 2 }],
      ['f', 'data.increment', { outputVar: 'counter', amount: '{var.num}' }],
      ['g', 'data.list_push', { outputVar: 'list', value: 'a' }],
      ['h', 'data.list_push', { outputVar: 'list', value: 'a', unique: true }],
      ['i', 'data.list_push', { outputVar: 'list', value: 'b', position: 'start' }],
      ['j2', 'data.list_remove', { outputVar: 'list', mode: 'value', value: 'a' }],
      ['k', 'data.set_property', { outputVar: 'obj', path: 'stats.wins', value: '{var.n}' }],
      ['l', 'data.to_json', { value: '{var.obj}', outputVar: 'json' }],
      ['m', 'data.parse_json', { text: '{var.json}', outputVar: 'parsed' }],
      ['n2', 'data.delete_variable', { outputVar: 's' }],
    ),
    { scope: { option: { amount: 7 } } },
  );
  assert.equal(res.ok, true, res.error?.message);
  assert.equal(res.vars.n, 7);
  assert.equal(res.vars.s, undefined);
  assert.deepEqual(res.vars.j, [1, 2, 3]);
  assert.equal(res.vars.num, 12.5);
  assert.equal(res.vars.counter, 14.5);
  assert.deepEqual(res.vars.list, ['b']);
  assert.deepEqual(res.vars.obj, { stats: { wins: 7 } });
  assert.equal(res.vars.json, '{"stats":{"wins":7}}');
  assert.deepEqual(res.vars.parsed, { stats: { wins: 7 } });
});

test('compare operators', () => {
  assert.equal(compareValues('10', 'gt', '9'), true, 'numeric compare');
  assert.equal(compareValues('abc', 'equals', 'ABC'), true);
  assert.equal(compareValues('abc', 'equals', 'ABC', true), false);
  assert.equal(compareValues('hello world', 'contains', 'WORLD'), true);
  assert.equal(compareValues(['a', 'b'], 'contains', 'b'), true);
  assert.equal(compareValues('hello', 'starts_with', 'he'), true);
  assert.equal(compareValues('hello', 'ends_with', 'lo'), true);
  assert.equal(compareValues('order-123', 'matches', '^order-\\d+$'), true);
  assert.equal(compareValues('', 'empty', ''), true);
  assert.equal(compareValues([], 'empty', ''), true);
  assert.equal(compareValues('x', 'not_empty', ''), true);
  assert.equal(compareValues('b', 'in_list', 'a, b, c'), true);
  assert.equal(compareValues('z', 'not_in_list', 'a,b'), true);
  assert.equal(compareValues(5, 'lte', 5), true);
  assert.equal(compareValues(true, 'equals', 'true'), true);
  assert.equal(compareValues('2024-01-02', 'gt', '2023-12-31'), true);
  assert.throws(() => compareValues('a', 'matches', '('), /Invalid regular expression/);
});

test('if/else branches with all/any', async () => {
  const g = graph(
    [
      ['c', 'condition.compare', { match: 'all', conditions: [{ left: '{option.n}', operator: 'gte', right: '5' }, { left: '{user.username}', operator: 'starts_with', right: 'al' }] }],
      ['yes', 'data.set_variable', { outputVar: 'r', value: 'yes' }],
      ['no', 'data.set_variable', { outputVar: 'r', value: 'no' }],
    ],
    [
      ['t', 'next', 'c'],
      ['c', 'true', 'yes'],
      ['c', 'false', 'no'],
    ],
  );
  assert.equal((await runGraph(g, { scope: { option: { n: 7 }, user: { username: 'alice' } } })).vars.r, 'yes');
  assert.equal((await runGraph(g, { scope: { option: { n: 3 }, user: { username: 'alice' } } })).vars.r, 'no');
});

test('switch, chance, in_dm, user_is', async () => {
  const g = graph(
    [
      ['s', 'condition.switch', { value: '{option.c}', case_1: 'red', case_2: 'blue' }],
      ['r', 'data.set_variable', { outputVar: 'x', value: 'R' }],
      ['b', 'data.set_variable', { outputVar: 'x', value: 'B' }],
      ['d', 'data.set_variable', { outputVar: 'x', value: 'D' }],
      ['c0', 'condition.chance', { percent: 0 }],
      ['c100', 'condition.chance', { percent: 100 }],
      ['dm', 'condition.in_dm', {}],
      ['ui', 'condition.user_is', { users: [{ user: '<@100000000000000001>' }] }],
      ['set', 'data.increment', { outputVar: 'hits' }],
    ],
    [
      ['t', 'next', 's'],
      ['s', 'case_1', 'r'],
      ['s', 'case_2', 'b'],
      ['s', 'default', 'd'],
      ['t', 'next', 'c0'],
      ['c0', 'true', 'set'],
      ['t', 'next', 'c100'],
      ['c100', 'true', 'set'],
      ['t', 'next', 'dm'],
      ['dm', 'true', 'set'],
      ['t', 'next', 'ui'],
      ['ui', 'true', 'set'],
    ],
  );
  const res = await runGraph(g, { scope: { option: { c: 'BLUE' }, user: { id: '100000000000000001' } } });
  assert.equal(res.vars.x, 'B');
  assert.equal(res.vars.hits, 3, 'chance 100 + in_dm (no guild) + user_is');
  const res2 = await runGraph(g, { scope: { option: { c: 'green' }, guild: { id: 'g' } } });
  assert.equal(res2.vars.x, 'D');
});

test('repeat, for_each with loop vars, nested loops and break', async () => {
  const g = graph(
    [
      ['rep', 'logic.repeat', { times: 3 }],
      ['inc', 'data.list_push', { outputVar: 'seen', value: '{loop.number}/{loop.count}' }],
      ['fe', 'logic.for_each', { list: '{var.names}', itemVar: 'outer' }],
      ['inner', 'logic.for_each', { list: 'x,y' }],
      ['push', 'data.list_push', { outputVar: 'pairs', value: '{var.outer}{loop.item}' }],
      ['cmp', 'condition.compare', { conditions: [{ left: '{var.outer}', operator: 'equals', right: 'b' }] }],
      ['brk', 'logic.break_loop', {}],
      ['after', 'data.set_variable', { outputVar: 'done', value: 'yes' }],
    ],
    [
      ['t', 'next', 'rep'],
      ['rep', 'each', 'inc'],
      ['rep', 'done', 'fe'],
      ['fe', 'each', 'cmp'],
      ['cmp', 'true', 'brk'],
      ['cmp', 'false', 'inner'],
      ['inner', 'each', 'push'],
      ['fe', 'done', 'after'],
    ],
  );
  const res = await runGraph(g, { scope: { var: { names: ['a', 'b', 'c'] } } });
  assert.equal(res.ok, true, res.error?.message);
  assert.deepEqual(res.vars.seen, ['1/3', '2/3', '3/3']);
  assert.deepEqual(res.vars.pairs, ['ax', 'ay'], 'break on "b" exits the outer loop');
  assert.equal(res.vars.done, 'yes');
});

test('limits: loop iteration cap, step cap, wait cap', async () => {
  const tooMany = await runGraph(chain(['rep', 'logic.repeat', { times: 5000 }]));
  assert.equal(tooMany.ok, false);
  assert.match(tooMany.error!.message, /limit is 1000/);

  // a node wired to itself loops until the step limit
  const services = makeServices();
  services.limits.maxSteps = 50;
  const loop = await runGraph(graph([['a', 'data.increment', { outputVar: 'i' }]], [['t', 'next', 'a'], ['a', 'next', 'a']]), { services });
  assert.equal(loop.ok, false);
  assert.match(loop.error!.message, /more than 50 blocks/);
  assert.equal(loop.vars.i, 50);

  // step limit cannot be caught by an error handle / try
  const services2 = makeServices();
  services2.limits.maxSteps = 20;
  const caught = await runGraph(
    graph(
      [
        ['try', 'logic.try', {}],
        ['a', 'data.increment', { outputVar: 'i' }],
        ['c', 'data.set_variable', { outputVar: 'caught', value: 'yes' }],
      ],
      [['t', 'next', 'try'], ['try', 'try', 'a'], ['a', 'next', 'a'], ['try', 'catch', 'c']],
    ),
    { services: services2 },
  );
  assert.equal(caught.ok, false);
  assert.equal(caught.vars.caught, undefined);

  const wait = await runGraph(chain(['w', 'logic.wait', { duration: '20m' }]));
  assert.equal(wait.ok, false);
  assert.match(wait.error!.message, /limited to/);
});

test('error handles, try/catch, throw, stop and disabled nodes', async () => {
  const g = graph(
    [
      ['bad', 'data.parse_json', { text: '{not json', outputVar: 'x' }],
      ['handled', 'data.set_variable', { outputVar: 'msg', value: '{error.message}' }],
      ['try', 'logic.try', {}],
      ['boom', 'logic.throw_error', { message: 'kaboom {user.username}' }],
      ['catch', 'data.set_variable', { outputVar: 'caught', value: '{error.message}|{error.nodeId}' }],
      ['then', 'data.set_variable', { outputVar: 'then', value: 'ran' }],
      ['off', 'data.set_variable', { outputVar: 'off', value: 'should not set' }, { disabled: true }],
      ['afterOff', 'data.set_variable', { outputVar: 'afterOff', value: 'yes' }],
      ['stop', 'logic.stop', {}],
      ['never', 'data.set_variable', { outputVar: 'never', value: 'x' }],
    ],
    [
      ['t', 'next', 'bad'],
      ['bad', 'error', 'handled'],
      ['handled', 'next', 'try'],
      ['try', 'try', 'boom'],
      ['try', 'catch', 'catch'],
      ['try', 'next', 'then'],
      ['then', 'next', 'off'],
      ['off', 'next', 'afterOff'],
      ['afterOff', 'next', 'stop'],
      ['t', 'next', 'never'],
    ],
  );
  const res = await runGraph(g, { scope: { user: { username: 'bob' } } });
  assert.equal(res.ok, true);
  assert.equal(res.stopped, true);
  assert.match(String(res.vars.msg), /Invalid JSON/);
  assert.equal(res.vars.caught, 'kaboom bob|boom');
  assert.equal(res.vars.then, 'ran');
  assert.equal(res.vars.off, undefined);
  assert.equal(res.vars.afterOff, 'yes');
  assert.equal(res.vars.never, undefined, 'stop ends the run before the second trigger edge');
});

test('unhandled failure reports node id and label; a loop body failure skips the loop', async () => {
  const res = await runGraph(chain(['x', 'math.evaluate', { expression: '1 +', outputVar: 'r' }, { label: 'My calc' }]));
  assert.equal(res.ok, false);
  assert.equal(res.error?.nodeId, 'x');
  assert.equal(res.error?.label, 'My calc');

  const g = graph(
    [
      ['rep', 'logic.repeat', { times: 3 }],
      ['boom', 'logic.throw_error', { message: 'inner' }],
      ['done', 'data.set_variable', { outputVar: 'done', value: 1 }],
    ],
    [['t', 'next', 'rep'], ['rep', 'each', 'boom'], ['rep', 'done', 'done']],
  );
  const r2 = await runGraph(g);
  assert.equal(r2.ok, false);
  assert.equal(r2.error?.nodeId, 'boom');
  assert.equal(r2.vars.done, undefined);
});

test('random branch only picks connected paths; run_flow shares variables', async () => {
  const g = graph(
    [
      ['rb', 'logic.random_branch', { weight_1: 0, weight_2: 1 }],
      ['p1', 'data.set_variable', { outputVar: 'p', value: 1 }],
      ['p2', 'data.set_variable', { outputVar: 'p', value: 2 }],
    ],
    [['t', 'next', 'rb'], ['rb', 'path_1', 'p1'], ['rb', 'path_2', 'p2']],
  );
  for (let i = 0; i < 5; i++) assert.equal((await runGraph(g)).vars.p, 2);

  const sub: RuntimeFlow = {
    id: 'sub',
    name: 'Helper',
    enabled: false,
    graph: graph([['t2', 'trigger.ready', {}], ['a', 'data.increment', { outputVar: 'n', amount: 10 }], ['s', 'logic.stop', {}]], [['t2', 'next', 'a'], ['a', 'next', 's']]),
  };
  const services = makeServices({ resolveFlow: (ref) => (ref === 'helper' || ref === 'sub' ? sub : undefined) });
  const res = await runGraph(
    chain(['set', 'data.set_variable', { outputVar: 'n', value: '1', valueType: 'number' }], ['call', 'logic.run_flow', { flow: 'helper' }], ['after', 'data.increment', { outputVar: 'n' }]),
    { services },
  );
  assert.equal(res.ok, true, res.error?.message);
  assert.equal(res.vars.n, 12, 'sub-flow changed the shared variable and its Stop only ended the sub-flow');
  const missing = await runGraph(chain(['call', 'logic.run_flow', { flow: 'nope' }]), { services });
  assert.match(missing.error!.message, /not found/);
});

test('text blocks', async () => {
  const res = await runGraph(
    chain(
      ['a', 'text.replace', { text: 'a-b-a', find: 'A', replaceWith: 'x', caseSensitive: false, outputVar: 'rep' }],
      ['b', 'text.regex_match', { text: 'order 42 for bob', pattern: '(\\d+) for (?<who>\\w+)', outputVar: 'm' }],
      ['c', 'text.regex_replace', { text: 'a1b22', pattern: '\\d+', flags: 'g', replacement: '#', outputVar: 'rr' }],
      ['d', 'text.split', { text: 'x, y,,z', separator: ',', outputVar: 'parts' }],
      ['e', 'text.join', { list: '{var.parts}', separator: '\\n', outputVar: 'joined' }],
      ['f', 'text.substring', { text: 'abcdef', start: -3, length: 2, outputVar: 'sub' }],
      ['g', 'text.case', { text: 'hello big world', mode: 'camel', outputVar: 'camel' }],
      ['h', 'text.length', { text: 'one two  three', mode: 'words', outputVar: 'words' }],
      ['i', 'text.pad', { text: '7', length: 3, char: '0', outputVar: 'pad' }],
      ['j', 'text.url_encode', { text: 'a b&c', outputVar: 'url' }],
      ['k', 'text.base64', { text: 'hello', outputVar: 'b64' }],
      ['l', 'text.format_number', { number: '1234567.5', style: 'compact', outputVar: 'compact' }],
      ['m2', 'text.random_choice', { options: 'only', outputVar: 'choice' }],
      ['n', 'text.random_string', { mode: 'digits', length: 6, outputVar: 'code' }],
      ['o', 'text.truncate', { text: 'abcdefghij', length: 5, outputVar: 'trunc' }],
      ['p', 'text.trim', { text: '  x  ', mode: 'start', outputVar: 'trim' }],
    ),
  );
  assert.equal(res.ok, true, res.error?.message);
  const v = res.vars as Record<string, any>;
  assert.equal(v.rep, 'x-b-x');
  assert.equal(v.m.match, '42 for bob');
  assert.deepEqual(v.m.groups, ['42', 'bob']);
  assert.equal(v.m.named.who, 'bob');
  assert.equal(v.rr, 'a#b#');
  assert.deepEqual(v.parts, ['x', 'y', 'z']);
  assert.equal(v.joined, 'x\ny\nz');
  assert.equal(v.sub, 'de');
  assert.equal(v.camel, 'helloBigWorld');
  assert.equal(v.words, 3);
  assert.equal(v.pad, '007');
  assert.equal(v.url, 'a%20b%26c');
  assert.equal(v.b64, 'aGVsbG8=');
  assert.equal(v.compact, '1.2M');
  assert.equal(v.choice, 'only');
  assert.match(v.code, /^\d{6}$/);
  assert.equal(v.trunc, 'abcd…');
  assert.equal(v.trim, 'x  ');

  const noMatch = await runGraph(graph([['r', 'text.regex_match', { text: 'abc', pattern: '\\d' }], ['n', 'data.set_variable', { outputVar: 'nm', value: 1 }]], [['t', 'next', 'r'], ['r', 'no_match', 'n']]));
  assert.equal(noMatch.vars.nm, 1);
});

test('math and time blocks; math is locked down', async () => {
  const res = await runGraph(
    chain(
      ['a', 'math.evaluate', { expression: '({var.level} + 1) ^ 2 * 100', outputVar: 'xp' }],
      ['b', 'math.evaluate', { expression: '10 / 3', precision: 2, outputVar: 'third' }],
      ['c', 'math.random', { min: 5, max: 5, outputVar: 'rnd' }],
      ['d', 'math.round', { value: '2.567', decimals: 1, mode: 'floor', outputVar: 'fl' }],
      ['e', 'math.aggregate', { values: '{var.scores}', mode: 'avg', outputVar: 'avg' }],
      ['f', 'math.clamp', { value: '150', min: 0, max: 100, outputVar: 'cl' }],
      ['g', 'time.add', { date: '2024-01-01T00:00:00Z', amount: '1d2h', outputVar: 'later' }],
      ['h', 'time.difference', { from: '2024-01-01T00:00:00Z', to: '{var.later}', unit: 'hours', outputVar: 'diff' }],
      ['i', 'time.format', { date: '{var.later}', format: 'custom', pattern: 'YYYY-MM-DD HH:mm', outputVar: 'fmt' }],
      ['j', 'time.format', { date: '{var.later}', format: 'discord', discordStyle: 'R', outputVar: 'disc' }],
      ['k', 'time.parse', { text: '2024-05-01T10:00:00Z', outputVar: 'parsed' }],
      ['l', 'time.format_duration', { value: '3700', outputVar: 'dur' }],
      ['m', 'time.format_duration', { value: '1h1m', mode: 'parse', outputVar: 'secs' }],
      ['n', 'time.now', { format: 'unix', outputVar: 'now' }],
      ['o', 'time.difference', { from: '2024-01-01T00:00:00Z', to: '2024-01-02T01:00:00Z', unit: 'human', outputVar: 'human' }],
    ),
    { scope: { var: { level: 4, scores: [1, 2, 3, 6] } } },
  );
  assert.equal(res.ok, true, res.error?.message);
  const v = res.vars as Record<string, any>;
  assert.equal(v.xp, 2500);
  assert.equal(v.third, 3.33);
  assert.equal(v.rnd, 5);
  assert.equal(v.fl, 2.5);
  assert.equal(v.avg, 3);
  assert.equal(v.cl, 100);
  assert.equal(v.later, '2024-01-02T02:00:00.000Z');
  assert.equal(v.diff, 26);
  assert.equal(v.fmt, '2024-01-02 02:00');
  assert.equal(v.disc, '<t:1704160800:R>');
  assert.equal(v.parsed.unix, 1714557600);
  assert.equal(v.dur, '1h 1m 40s');
  assert.equal(v.secs, 3660);
  assert.ok(Math.abs(v.now - Date.now() / 1000) < 5);
  assert.equal(v.human, '1d 1h');

  for (const expr of ['import({a: 1})', 'evaluate("1+1")', 'parse("1")', 'createUnit("foo")', '1:100000000']) {
    const r = await runGraph(chain(['x', 'math.evaluate', { expression: expr }]));
    assert.equal(r.ok, false, `${expr} must fail`);
  }
});

test('send_message replies to a fake interaction, then follows up', async () => {
  const ix = fakeInteraction();
  const res = await runGraph(
    chain(
      ['a', 'action.send_message', { target: 'reply', content: 'Pong {user.username}!', ephemeral: true }],
      ['b', 'action.send_message', { target: 'reply', content: 'Second', embeds: [{ embed: { title: 'T', color: '#ff0000', fields: [{ name: 'a', value: 'b', inline: true }] } }] }],
    ),
    { scope: { user: { username: 'alice' } }, discord: { interaction: ix } },
  );
  assert.equal(res.ok, true, res.error?.message);
  assert.equal(ix.calls[0][0], 'reply');
  assert.equal(ix.calls[0][1].content, 'Pong alice!');
  assert.equal(ix.calls[0][1].flags & 64, 64, 'ephemeral flag');
  assert.equal(ix.calls[1][0], 'followUp');
  assert.deepEqual(ix.calls[1][1].embeds[0], { title: 'T', color: 0xff0000, fields: [{ name: 'a', value: 'b', inline: true }] });
  assert.equal((res.vars.sent as { id: string }).id, 'follow2');
});

test('auto-defer: slow flow defers, then the reply edits the placeholder; unanswered placeholder is deleted', async () => {
  const ix = fakeInteraction();
  const res = await runGraph(chain(['w', 'logic.wait', { duration: '0.15' }], ['a', 'action.send_message', { content: 'done' }]), {
    discord: { interaction: ix },
    autoDefer: { mode: 'reply', ephemeral: true, afterMs: 20 },
  });
  assert.equal(res.ok, true, res.error?.message);
  assert.deepEqual(
    ix.calls.map((c: [string]) => c[0]),
    ['deferReply', 'editReply'],
  );
  assert.equal(ix.calls[0][1].flags, 64);

  const ix2 = fakeInteraction();
  await runGraph(chain(['w', 'logic.wait', { duration: '0.1' }]), { discord: { interaction: ix2 }, autoDefer: { mode: 'reply', ephemeral: false, afterMs: 10 } });
  assert.deepEqual(
    ix2.calls.map((c: [string]) => c[0]),
    ['deferReply', 'deleteReply'],
  );

  // component interactions are acknowledged silently when the flow does not answer
  const ix3 = fakeInteraction({ message: { id: 'm1', edit: async () => undefined }, update: async () => undefined, customId: 'btn' });
  const r3 = await runGraph(chain(['n', 'data.set_variable', { outputVar: 'x', value: 1 }]), { discord: { interaction: ix3 } });
  assert.equal(r3.ok, true);
  assert.deepEqual(
    ix3.calls.map((c: [string]) => c[0]),
    ['deferUpdate'],
  );
});

test('reply falls back to the triggering message, then the channel', async () => {
  const replies: unknown[] = [];
  const message = { id: 'm1', reply: async (p: unknown) => (replies.push(p), { id: 'r1', channelId: 'c1' }) };
  const res = await runGraph(chain(['a', 'action.send_message', { content: 'hi' }]), { discord: { message } });
  assert.equal(res.ok, true, res.error?.message);
  assert.equal(replies.length, 1);
  const sent: unknown[] = [];
  const channel = { id: 'c1', send: async (p: unknown) => (sent.push(p), { id: 's1' }) };
  await runGraph(chain(['a', 'action.send_message', { content: 'hi' }]), { discord: { channel } });
  assert.equal(sent.length, 1);
  const none = await runGraph(chain(['a', 'action.send_message', { content: 'hi' }]));
  assert.equal(none.ok, false);
  const empty = await runGraph(chain(['a', 'action.send_message', { content: '' }]), { discord: { channel } });
  assert.match(empty.error!.message, /empty message/);
});

test('log block emits through the services logger', async () => {
  const res = await runGraph(chain(['l', 'action.log', { level: 'warn', message: 'hello {var.x}' }]), { scope: { var: { x: 1 } } });
  const entry = res.services.logs.find((l) => l.message === 'hello 1');
  assert.ok(entry);
  assert.equal(entry!.level, 'warn');
  assert.equal(entry!.nodeId, 'l');
  assert.equal(entry!.flowId, 'f1');
});

test('ephemeral reply after a public auto-defer replaces the placeholder privately', async () => {
  const ix = fakeInteraction();
  await runGraph(chain(['w', 'logic.wait', { duration: '0.1' }], ['a', 'action.send_message', { content: 'secret', ephemeral: true }]), {
    discord: { interaction: ix },
    autoDefer: { mode: 'reply', ephemeral: false, afterMs: 10 },
  });
  assert.deepEqual(
    ix.calls.map((c: [string]) => c[0]),
    ['deferReply', 'deleteReply', 'followUp'],
  );
  assert.equal(ix.calls[2][1].flags & 64, 64);
});
