import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateGraph, type FlowGraph, type GraphIssue } from '@genius/shared';
import { chain, graph } from './helpers';

const errors = (g: FlowGraph) => validateGraph(g).filter((i) => i.severity === 'error');
const warnings = (g: FlowGraph) => validateGraph(g).filter((i) => i.severity === 'warning');
const has = (issues: GraphIssue[], re: RegExp, nodeId?: string) => issues.some((i) => re.test(i.message) && (nodeId === undefined || i.nodeId === nodeId));

test('a valid flow has no errors or warnings', () => {
  const g = graph(
    [
      ['t', 'trigger.slash_command', { name: 'ping', description: 'Pong!', options: [{ name: 'target', description: 'Who', type: 'user', required: true }, { name: 'reason', description: 'Why', type: 'string' }] }],
      ['s', 'action.send_message', { content: 'Pong {option.target.mention} {user.username | upper}' }],
    ],
    [['t', 'next', 's']],
  );
  assert.deepEqual(validateGraph(g), []);
});

test('trigger count and unknown types', () => {
  assert.ok(has(errors({ nodes: [], edges: [] }), /Add a trigger/));
  const two = graph([['a', 'trigger.ready'], ['b', 'trigger.message_create']], []);
  assert.ok(has(errors(two), /only have one trigger/, 'b'));
  const unknown = graph([['x', 'action.nope', {}]], [['t', 'next', 'x']]);
  assert.ok(has(errors(unknown), /Unknown block type/, 'x'));
});

test('required fields respect showIf and defaults', () => {
  assert.ok(has(errors(chain(['h', 'action.http_request', {}])), /URL is required/, 'h'));
  // token only required when auth = bearer
  assert.equal(errors(chain(['h', 'action.http_request', { url: 'https://x.y' }])).length, 0);
  assert.ok(has(errors(chain(['h', 'action.http_request', { url: 'https://x.y', auth: 'bearer' }])), /Token is required/));
  // send_message channel has a default → fine
  assert.equal(errors(chain(['s', 'action.send_message', { target: 'channel', content: 'x' }])).length, 0);
  assert.ok(has(errors(chain(['s', 'action.send_message', { target: 'channel', channel: '', content: 'x' }])), /Channel is required/));
  // list item required fields
  const modal = chain(['m', 'action.show_modal', { title: 'T', fields: [{ customId: '', label: 'L' }] }]);
  assert.ok(has(errors(modal), /Inputs #1 → Field ID is required/));
});

test('field formats: numbers, durations, variables, selects', () => {
  assert.ok(has(errors(chain(['r', 'logic.repeat', { times: 'abc' }])), /must be a number/));
  assert.ok(has(errors(chain(['r', 'logic.repeat', { times: 5000 }])), /at most 1000/));
  assert.equal(errors(chain(['r', 'logic.repeat', { times: '{var.n}' }])).length, 0, 'templates skip numeric checks');
  assert.ok(has(errors(chain(['w', 'logic.wait', { duration: 'soon' }])), /not a valid duration/));
  assert.ok(has(errors(chain(['w', 'logic.wait', { duration: '20m' }])), /15 minutes/));
  assert.ok(has(errors(chain(['v', 'data.set_variable', { outputVar: '{bad}' }])), /variable name/));
  assert.ok(has(warnings(chain(['c', 'text.case', { text: 'x', mode: 'shouting' }])), /not a valid choice/));
  assert.ok(has(warnings(chain(['l', 'action.log', { message: '{nope.x} {user.id | wat}' }])), /Unknown variable/));
  assert.ok(has(warnings(chain(['l', 'action.log', { message: '{user.id | wat}' }])), /Unknown filter "wat"/));
  assert.ok(has(errors(chain(['r', 'text.regex_match', { text: 'x', pattern: '(' }])), /Invalid regular expression/));
});

test('edges: missing nodes, unknown handles, incoming to trigger, unreachable', () => {
  const g: FlowGraph = {
    nodes: [
      { id: 't', type: 'trigger.message_create', position: { x: 0, y: 0 }, data: {} },
      { id: 'a', type: 'data.set_variable', position: { x: 0, y: 0 }, data: { outputVar: 'x' } },
      { id: 'island', type: 'data.set_variable', position: { x: 0, y: 0 }, data: { outputVar: 'y' } },
    ],
    edges: [
      { id: 'e1', source: 't', sourceHandle: 'next', target: 'a' },
      { id: 'e2', source: 'a', sourceHandle: 'true', target: 'a' },
      { id: 'e3', source: 'a', sourceHandle: 'next', target: 'ghost' },
      { id: 'e4', source: 'a', sourceHandle: 'next', target: 't' },
    ],
  };
  const issues = validateGraph(g);
  assert.ok(has(issues, /has no output "true"/, 'a'));
  assert.ok(has(issues, /points to a missing block/, 'a'));
  assert.ok(has(issues, /Triggers cannot have incoming/, 't'));
  assert.ok(has(issues, /never run/, 'island'));
  assert.ok(issues.find((i) => i.nodeId === 'island')!.severity === 'warning');
});

test('slash command naming rules', () => {
  const cmd = (data: Record<string, unknown>) => errors(graph([['t', 'trigger.slash_command', { description: 'd', ...data }]], []));
  assert.ok(has(cmd({ name: 'Ping' }), /lowercase/));
  assert.ok(has(cmd({ name: 'hello world!' }), /may only contain/));
  assert.ok(has(cmd({ name: 'a'.repeat(33) }), /at most 32/));
  assert.equal(cmd({ name: 'config set' }).length, 0, 'subcommands');
  assert.equal(cmd({ name: 'admin user ban' }).length, 0, 'subcommand groups');
  assert.ok(has(cmd({ name: 'a b c d' }), /at most 3 words/));
  assert.ok(has(cmd({ name: 'x', description: 'd'.repeat(101) }), /at most 100/));
  const opt = (name: string, required = false) => ({ name, description: 'd', type: 'string', required });
  assert.ok(has(cmd({ name: 'x', options: [opt('dup'), opt('dup')] }), /Duplicate option name/));
  assert.ok(has(cmd({ name: 'x', options: [opt('Upper')] }), /lowercase/));
  assert.ok(has(cmd({ name: 'x', options: [opt('opt'), opt('req', true)] }), /required options must come before/));
  assert.ok(has(cmd({ name: 'x', options: Array.from({ length: 26 }, (_, i) => opt(`o${i}`)) }), /at most 25/));
  assert.ok(has(cmd({ name: 'x', options: [{ name: 'n', description: 'd', type: 'integer', choices: [{ name: 'One', value: '1.5' }] }] }), /integer value/));
  const ctx = errors(graph([['t', 'trigger.user_context_menu', { name: 'View Profile' }]], []));
  assert.equal(ctx.length, 0, 'context menus allow spaces and capitals');
});

test('interval minimum, components and modal limits', () => {
  assert.ok(has(errors(graph([['t', 'trigger.interval', { every: 5, unit: 'seconds' }]], [])), /at least 10 seconds/));
  assert.equal(errors(graph([['t', 'trigger.interval', { every: 10, unit: 'seconds' }]], [])).length, 0);
  const comps = [
    {
      components: [
        { kind: 'button', style: 'primary', label: 'A', customId: 'same' },
        { kind: 'button', style: 'secondary', label: 'B', customId: 'same' },
        { kind: 'button', style: 'link', label: 'Docs' },
      ],
    },
    { components: [{ kind: 'select', menuType: 'string', customId: 'sel', options: [] }, { kind: 'button', style: 'primary', label: 'X', customId: 'x' }] },
  ];
  const issues = errors(chain(['s', 'action.send_message', { content: 'x', components: comps }]));
  assert.ok(has(issues, /Duplicate custom ID "same"/));
  assert.ok(has(issues, /link buttons need a URL/));
  assert.ok(has(issues, /select menu must be alone/));
  assert.ok(has(issues, /at least one option/));
  const modal = chain(['m', 'action.show_modal', { title: 'T', fields: [{ customId: 'a', label: 'A' }, { customId: 'a', label: 'B' }] }]);
  assert.ok(has(errors(modal), /Duplicate modal field ID/));
});
