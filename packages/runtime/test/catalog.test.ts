import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { BLOCKS, CATEGORIES, ALL_CATEGORIES, GLOBAL_VARIABLES, TEMPLATE_ROOTS, defaultBlockData, flowKindForTrigger, getBlock, validateGraph, type FieldDef } from '@genius/shared';
import { EXECUTORS } from '../src/executors';
import { buildCommands } from '../src/services/commands';
import { requiredIntentNames } from '../src/services/intents';
import { graph } from './helpers';

const require = createRequire(import.meta.url);

test('block types are unique and well-formed', () => {
  const types = BLOCKS.map((b) => b.type);
  assert.equal(new Set(types).size, types.length, 'duplicate block types');
  assert.ok(BLOCKS.length >= 130, `catalog has ${BLOCKS.length} blocks`);
  const catIds = new Set(ALL_CATEGORIES.map((c) => c.id));
  for (const b of BLOCKS) {
    assert.ok(/^[a-z]+\.[a-z0-9_]+$/.test(b.type), `type format ${b.type}`);
    assert.ok(catIds.has(b.category), `${b.type} category ${b.category}`);
    assert.ok(b.label && b.description, `${b.type} label/description`);
    const keys = b.fields.map((f) => f.key);
    assert.equal(new Set(keys).size, keys.length, `${b.type} duplicate field keys`);
    const handles = b.outputs.map((h) => h.id);
    assert.equal(new Set(handles).size, handles.length, `${b.type} duplicate handles`);
    if (b.kind === 'trigger') assert.deepEqual(handles, ['next'], `${b.type} triggers output next`);
    for (const p of b.provides ?? []) assert.ok((TEMPLATE_ROOTS as readonly string[]).includes(p.path.split('.')[0].split(' ')[0]), `${b.type} provides ${p.path}`);
  }
  for (const c of CATEGORIES) assert.ok(BLOCKS.some((b) => b.category === c.id), `empty category ${c.id}`);
  assert.ok(GLOBAL_VARIABLES.every((v) => v.path.startsWith('bot.') || v.path.startsWith('time.')));
});

test('seed block types and field keys still exist', () => {
  const seed: Record<string, string[]> = {
    'trigger.slash_command': ['name', 'description', 'options', 'defaultPermissions', 'dmPermission', 'ephemeral'],
    'trigger.message_create': ['ignoreBots', 'channel'],
    'action.send_message': ['target', 'channel', 'user', 'content', 'embeds', 'components', 'ephemeral', 'outputVar'],
    'action.add_role': ['user', 'role', 'reason'],
    'action.timeout_member': ['user', 'duration', 'reason'],
    'action.react': ['channel', 'message', 'emoji'],
    'action.set_presence': ['status', 'activities', 'text'],
    'condition.compare': ['match', 'conditions'],
    'data.set_variable': ['outputVar', 'value'],
    'action.http_request': ['method', 'url', 'headers', 'body', 'outputVar'],
  };
  for (const [type, keys] of Object.entries(seed)) {
    const b = getBlock(type);
    assert.ok(b, `missing seed block ${type}`);
    for (const k of keys) assert.ok(b!.fields.some((f) => f.key === k), `${type} lost field ${k}`);
  }
  assert.equal(flowKindForTrigger('trigger.slash_command'), 'command');
  assert.equal(flowKindForTrigger('trigger.message_context_menu'), 'command');
  assert.equal(flowKindForTrigger('trigger.message_create'), 'event');
  assert.equal(flowKindForTrigger(null), 'event');
});

test('every non-trigger block has an executor; every trigger is handled by the bot runtime', () => {
  for (const b of BLOCKS) if (b.kind !== 'trigger') assert.equal(typeof EXECUTORS[b.type], 'function', `no executor for ${b.type}`);
  for (const t of Object.keys(EXECUTORS)) assert.ok(getBlock(t), `executor for unknown block ${t}`);
  const src = ['../src/events.ts', '../src/bot.ts'].map((p) => fs.readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')).join('\n');
  for (const b of BLOCKS.filter((x) => x.kind === 'trigger')) {
    const literal = src.includes(`'${b.type}'`);
    const templated = /^trigger\.(channel|role)_(create|delete|update)$/.test(b.type) || /^trigger\.voice_(join|leave|move)$/.test(b.type) || /^trigger\.reaction_(add|remove)$/.test(b.type);
    assert.ok(literal || templated, `trigger ${b.type} is not handled in events.ts/bot.ts`);
    if (templated && !literal) assert.ok(src.includes(`'${b.type}'`) || src.includes(b.type.split('_')[0].replace('trigger.', '')), b.type);
  }
});

test('icons exist in lucide-react', () => {
  const { icons } = require('lucide-react') as { icons: Record<string, unknown> };
  const missing = [...BLOCKS.map((b) => b.icon), ...ALL_CATEGORIES.map((c) => c.icon)].filter((i) => !icons[i]);
  assert.deepEqual([...new Set(missing)], []);
});

function walkFields(fields: FieldDef[], where: string, check: (f: FieldDef, siblings: FieldDef[], where: string) => void) {
  for (const f of fields) {
    check(f, fields, where);
    if (f.itemFields) walkFields(f.itemFields, `${where} → ${f.key}`, check);
  }
}

test('showIf references, select defaults, list item fields', () => {
  for (const b of BLOCKS) {
    walkFields(b.fields, b.type, (f, siblings, where) => {
      const conds = f.showIf ? (Array.isArray(f.showIf) ? f.showIf : [f.showIf]) : [];
      for (const c of conds) {
        const sib = siblings.find((s) => s.key === c.field);
        assert.ok(sib && sib !== f, `${where}.${f.key} showIf → unknown sibling "${c.field}"`);
        const values = [c.equals, c.notEquals, ...(c.in ?? [])].filter((v) => v !== undefined);
        if (sib!.type === 'select') for (const v of values) assert.ok(sib!.options!.some((o) => o.value === v), `${where}.${f.key} showIf value "${String(v)}" not an option of ${sib!.key}`);
      }
      if ((f.type === 'select' || f.type === 'multiselect') && !f.options?.length) assert.fail(`${where}.${f.key} has no options`);
      if (f.type === 'select' && f.default !== undefined) assert.ok(f.options!.some((o) => o.value === f.default), `${where}.${f.key} default "${String(f.default)}" not an option`);
      if (f.type === 'multiselect' && f.default !== undefined) for (const v of f.default as string[]) assert.ok(f.options!.some((o) => o.value === v), `${where}.${f.key} default ${v}`);
      if (f.type === 'list') assert.ok(f.itemFields?.length, `${where}.${f.key} list without itemFields`);
      if (f.type === 'variable' && typeof f.default === 'string' && f.default) assert.match(f.default, /^[A-Za-z_][A-Za-z0-9_]*$/, `${where}.${f.key}`);
    });
  }
});

test('a fresh node of every block with defaults has no unexpected validation errors in required-free blocks', () => {
  for (const b of BLOCKS) {
    if (b.kind === 'trigger') continue;
    const g = graph([['n', b.type, defaultBlockData(b.type)]], [['t', 'next', 'n']]);
    const issues = validateGraph(g).filter((i) => i.severity === 'error');
    const required = b.fields.some((f) => f.required && (f.default === undefined || f.default === '' || (Array.isArray(f.default) && !f.default.length)));
    if (!required) assert.deepEqual(issues, [], `${b.type} defaults are invalid: ${issues.map((i) => i.message).join('; ')}`);
  }
});

test('command builder: subcommands, options, duplicates, intents', () => {
  const flow = (id: string, type: string, data: Record<string, unknown>, enabled = true) => ({ id, name: id, enabled, graph: graph([['t', type, data]], []) });
  const built = buildCommands([
    flow('ping', 'trigger.slash_command', { name: 'ping', description: 'Pong', options: [{ name: 'opt', description: 'o', type: 'string' }, { name: 'n', description: 'n', type: 'integer', required: true, choices: [{ name: 'One', value: '1' }], minValue: 0 }] }),
    flow('dup', 'trigger.slash_command', { name: 'ping', description: 'again' }),
    flow('cfgset', 'trigger.slash_command', { name: 'config set', description: 'Set' }),
    flow('cfgget', 'trigger.slash_command', { name: 'config get', description: 'Get' }),
    flow('grp', 'trigger.slash_command', { name: 'config role add', description: 'Add role' }),
    flow('menu', 'trigger.user_context_menu', { name: 'View Profile', defaultPermissions: ['ManageMessages'] }),
    flow('off', 'trigger.slash_command', { name: 'disabled', description: 'x' }, false),
  ]);
  assert.equal(built.body.length, 3);
  const ping = built.body.find((c) => c.name === 'ping');
  assert.equal(ping.options[0].name, 'n', 'required options first');
  assert.deepEqual(ping.options[0].choices, [{ name: 'One', value: 1 }]);
  assert.equal(ping.options[0].min_value, 0);
  const config = built.body.find((c) => c.name === 'config');
  assert.deepEqual(
    config.options.map((o: { type: number; name: string }) => `${o.type}:${o.name}`),
    ['1:set', '1:get', '2:role'],
  );
  const menu = built.body.find((c) => c.type === 2);
  assert.equal(menu.default_member_permissions, String(1n << 13n));
  assert.ok(built.warnings.some((w) => /Duplicate command "\/ping"/.test(w)));
  assert.ok(built.routes.has('slash:config role add'));
  assert.ok(built.routes.has('user:View Profile'));

  const intents = requiredIntentNames([
    flow('a', 'trigger.member_join', {}),
    { id: 'b', name: 'b', enabled: true, graph: graph([['t', 'trigger.ready', {}], ['w', 'action.wait_for_message', {}]], [['t', 'next', 'w']]) },
    flow('c', 'trigger.voice_join', {}, false),
  ]);
  assert.deepEqual(intents, ['DirectMessages', 'GuildMembers', 'GuildMessages', 'Guilds', 'MessageContent']);
});
