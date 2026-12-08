import type { FlowGraph, FlowNode } from '../graph';
import { TEMPLATE_FILTERS, TEMPLATE_ROOTS, hasTemplate, parseDuration, parseTemplate, type TemplateArg } from '../templates';
import type { BlockDef, ComponentRowValue, FieldDef, ShowIf } from './types';
import { CATALOG } from './catalog';

export interface GraphIssue {
  /** null = whole-graph issue (e.g. "no trigger"). */
  nodeId: string | null;
  /** Field key when the issue is about a specific field. */
  field?: string;
  severity: 'error' | 'warning';
  message: string;
}

/** Discord chat-input command / option name rule (lowercase variant enforced separately). */
export const SLASH_NAME_RE = /^[-_\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;
/** Variable names written by `variable` fields. */
export const VARIABLE_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

const byType = new Map(CATALOG.map((b) => [b.type, b]));
const FILTER_NAMES = new Set(TEMPLATE_FILTERS.map((f) => f.name));
const ROOTS = new Set<string>(TEMPLATE_ROOTS);

/** Validates one slash command name part. Returns an error message or null. */
export function validateCommandName(name: string): string | null {
  if (!name) return 'Name is required.';
  if (name.length > 32) return 'Name must be at most 32 characters.';
  if (!SLASH_NAME_RE.test(name)) return 'Name may only contain letters, numbers, "-" and "_" (no spaces).';
  if (name !== name.toLowerCase()) return 'Name must be lowercase.';
  return null;
}

function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
}

function valueOf(field: FieldDef, data: Record<string, unknown>): unknown {
  const v = data[field.key];
  return v === undefined ? field.default : v;
}

/** Evaluates FieldDef.showIf against sibling values (defaults applied). */
export function isFieldVisible(field: FieldDef, siblings: Record<string, unknown>, defs: FieldDef[]): boolean {
  if (!field.showIf) return true;
  const conds: ShowIf[] = Array.isArray(field.showIf) ? field.showIf : [field.showIf];
  return conds.every((c) => {
    const sib = defs.find((d) => d.key === c.field);
    // a hidden sibling counts as hidden → this field is hidden too
    if (sib && !isFieldVisible(sib, siblings, defs)) return false;
    const v = sib ? valueOf(sib, siblings) : siblings[c.field];
    if ('equals' in c && c.equals !== undefined && v !== c.equals) return false;
    if ('notEquals' in c && c.notEquals !== undefined && v === c.notEquals) return false;
    if (c.in && !c.in.includes(v as never)) return false;
    if (c.truthy !== undefined && c.truthy !== (!isEmpty(v) && v !== false)) return false;
    return true;
  });
}

const TEMPLATABLE_DEFAULT = new Set(['text', 'textarea', 'code', 'number', 'duration', 'color', 'emoji', 'channel', 'role', 'user', 'guild', 'message']);

function argPaths(a: TemplateArg): string[][] {
  return a.kind === 'path' ? [a.path] : [];
}

function checkTemplate(s: string, push: (sev: GraphIssue['severity'], msg: string) => void) {
  if (!s.includes('{')) return;
  for (const part of parseTemplate(s)) {
    if (part.kind !== 'expr') continue;
    const paths = [...argPaths(part.expr.head), ...part.expr.filters.flatMap((f) => f.args.flatMap(argPaths))];
    for (const p of paths) {
      if (!ROOTS.has(p[0])) push('warning', `Unknown variable "{${p.join('.')}}" — variables start with ${[...ROOTS].slice(0, 6).join(', ')}, …`);
    }
    for (const f of part.expr.filters) {
      if (!FILTER_NAMES.has(f.name)) push('warning', `Unknown filter "${f.name}" in {${part.source.trim()}}.`);
    }
  }
}

function validateComponents(rows: unknown, push: (sev: GraphIssue['severity'], msg: string) => void, seenIds: Set<string>) {
  if (!Array.isArray(rows)) return;
  if (rows.length > 5) push('error', 'A message can have at most 5 component rows.');
  for (const [ri, row] of (rows as ComponentRowValue[]).entries()) {
    const comps = Array.isArray(row?.components) ? row.components : [];
    if (!comps.length) continue;
    const selects = comps.filter((c) => c?.kind === 'select');
    if (selects.length && comps.length > 1) push('error', `Row ${ri + 1}: a select menu must be alone in its row.`);
    if (comps.length > 5) push('error', `Row ${ri + 1}: at most 5 buttons per row.`);
    for (const c of comps) {
      if (!c) continue;
      if (c.kind === 'button') {
        if (isEmpty(c.label) && isEmpty(c.emoji)) push('error', `Row ${ri + 1}: a button needs a label or emoji.`);
        if (typeof c.label === 'string' && c.label.length > 80) push('error', `Row ${ri + 1}: button label exceeds 80 characters.`);
        if (c.style === 'link') {
          if (isEmpty(c.url)) push('error', `Row ${ri + 1}: link buttons need a URL.`);
        } else if (isEmpty(c.customId)) push('error', `Row ${ri + 1}: button "${c.label ?? ''}" needs a custom ID.`);
      } else if (c.kind === 'select') {
        if (isEmpty(c.customId)) push('error', `Row ${ri + 1}: select menu needs a custom ID.`);
        if (c.menuType === 'string' && (!Array.isArray(c.options) || c.options.length === 0)) push('error', `Row ${ri + 1}: select menu needs at least one option.`);
        if (Array.isArray(c.options) && c.options.length > 25) push('error', `Row ${ri + 1}: select menus support at most 25 options.`);
      }
      const id = c.kind === 'button' && c.style === 'link' ? undefined : c.customId;
      if (typeof id === 'string' && id) {
        if (id.length > 100) push('error', `Custom ID "${id.slice(0, 20)}…" exceeds 100 characters.`);
        if (!hasTemplate(id)) {
          if (seenIds.has(id)) push('error', `Duplicate custom ID "${id}" on the same message.`);
          seenIds.add(id);
        }
      }
    }
  }
}

function validateFields(
  defs: FieldDef[],
  data: Record<string, unknown>,
  push: (sev: GraphIssue['severity'], msg: string, field?: string) => void,
  rootKey: string | null,
  label: string,
) {
  for (const f of defs) {
    if (!isFieldVisible(f, data, defs)) continue;
    const key = rootKey ?? f.key;
    const v = valueOf(f, data);
    const name = label ? `${label} → ${f.label}` : f.label;
    if (f.required && isEmpty(v)) {
      push('error', `${name} is required.`, key);
      continue;
    }
    if (isEmpty(v)) continue;
    const templ = f.templatable ?? TEMPLATABLE_DEFAULT.has(f.type);
    const tpl = templ && hasTemplate(v);
    switch (f.type) {
      case 'number': {
        if (tpl) break;
        const num = typeof v === 'number' ? v : Number(String(v).trim());
        if (!Number.isFinite(num)) push('error', `${name} must be a number.`, key);
        else {
          if (f.min !== undefined && num < f.min) push('error', `${name} must be at least ${f.min}.`, key);
          if (f.max !== undefined && num > f.max) push('error', `${name} must be at most ${f.max}.`, key);
        }
        break;
      }
      case 'duration':
        if (!tpl && parseDuration(v) === null) push('error', `${name} is not a valid duration (e.g. 30s, 10m, 1h30m).`, key);
        break;
      case 'select':
        if (f.options && !f.options.some((o) => o.value === v)) push('warning', `${name}: "${String(v)}" is not a valid choice.`, key);
        break;
      case 'multiselect':
        if (f.options && Array.isArray(v)) {
          const bad = v.filter((x) => !f.options!.some((o) => o.value === x));
          if (bad.length) push('warning', `${name}: unknown choice(s) ${bad.join(', ')}.`, key);
        }
        break;
      case 'variable':
        if (typeof v !== 'string' || !VARIABLE_NAME_RE.test(v)) push('error', `${name} must be a variable name (letters, digits, _; no braces).`, key);
        break;
      case 'color':
        if (!tpl && typeof v === 'string' && !/^#?[0-9a-f]{6}$/i.test(v.trim())) push('warning', `${name} should be a hex color like #5865F2.`, key);
        break;
      case 'list':
        if (Array.isArray(v)) {
          if (f.maxItems !== undefined && v.length > f.maxItems) push('error', `${name}: at most ${f.maxItems} items.`, key);
          if (f.itemFields)
            v.forEach((item, idx) => {
              if (item && typeof item === 'object') validateFields(f.itemFields!, item as Record<string, unknown>, push, key, `${name} #${idx + 1}`);
            });
        }
        break;
      case 'components':
        validateComponents(v, (sev, msg) => push(sev, msg, key), new Set());
        break;
    }
    if (templ && typeof v === 'string') checkTemplate(v, (sev, msg) => push(sev, `${name}: ${msg}`, key));
  }
}

function validateSlashCommand(node: FlowNode, push: (sev: GraphIssue['severity'], msg: string, field?: string) => void) {
  const name = typeof node.data.name === 'string' ? node.data.name.trim() : '';
  if (name) {
    const parts = name.split(/\s+/);
    if (parts.length > 3) push('error', 'Command name can have at most 3 words (command, group, subcommand).', 'name');
    for (const p of parts) {
      const err = validateCommandName(p);
      if (err) push('error', parts.length > 1 ? `"${p}": ${err}` : err, 'name');
    }
  }
  const desc = node.data.description;
  if (typeof desc === 'string' && desc.length > 100) push('error', 'Description must be at most 100 characters.', 'description');
  const options = Array.isArray(node.data.options) ? (node.data.options as Record<string, unknown>[]) : [];
  if (options.length > 25) push('error', 'A command can have at most 25 options.', 'options');
  const seen = new Set<string>();
  let sawOptional = false;
  options.forEach((o, i) => {
    const label = `Option #${i + 1}`;
    const oname = typeof o?.name === 'string' ? o.name : '';
    if (oname) {
      const err = validateCommandName(oname);
      if (err) push('error', `${label} "${oname}": ${err}`, 'options');
      if (seen.has(oname)) push('error', `Duplicate option name "${oname}".`, 'options');
      seen.add(oname);
    }
    if (typeof o?.description === 'string' && o.description.length > 100) push('error', `${label}: description must be at most 100 characters.`, 'options');
    if (o?.required) {
      if (sawOptional) push('error', `${label} "${oname}": required options must come before optional ones.`, 'options');
    } else sawOptional = true;
    const choices = Array.isArray(o?.choices) ? (o.choices as Record<string, unknown>[]) : [];
    if (choices.length > 25) push('error', `${label}: at most 25 choices.`, 'options');
    const type = (o?.type as string) ?? 'string';
    if (choices.length && (type === 'integer' || type === 'number')) {
      for (const c of choices) {
        const n = Number(c?.value);
        if (!Number.isFinite(n) || (type === 'integer' && !Number.isInteger(n))) push('error', `${label}: choice "${String(c?.name ?? '')}" must have a${type === 'integer' ? 'n integer' : ' numeric'} value.`, 'options');
      }
    }
    if (o?.minValue !== undefined && o?.maxValue !== undefined && o.minValue !== '' && o.maxValue !== '' && Number(o.minValue) > Number(o.maxValue))
      push('error', `${label}: min value is greater than max value.`, 'options');
  });
}

function validateTrigger(node: FlowNode, push: (sev: GraphIssue['severity'], msg: string, field?: string) => void) {
  switch (node.type) {
    case 'trigger.slash_command':
      validateSlashCommand(node, push);
      break;
    case 'trigger.user_context_menu':
    case 'trigger.message_context_menu': {
      const name = typeof node.data.name === 'string' ? node.data.name : '';
      if (name.length > 32) push('error', 'Menu label must be at most 32 characters.', 'name');
      break;
    }
    case 'trigger.interval': {
      const every = Number(node.data.every ?? 1);
      const unit = String(node.data.unit ?? 'hours');
      const mult = { seconds: 1, minutes: 60, hours: 3600, days: 86400 }[unit] ?? 3600;
      if (Number.isFinite(every) && every * mult < 10) push('error', 'Intervals must be at least 10 seconds.', 'every');
      break;
    }
    case 'trigger.message_create':
      if (node.data.matchType === 'regex' && typeof node.data.pattern === 'string') {
        try {
          new RegExp(node.data.pattern);
        } catch {
          push('error', 'Invalid regular expression.', 'pattern');
        }
      }
      break;
    case 'trigger.button_click':
    case 'trigger.select_menu':
    case 'trigger.modal_submit':
      if (node.data.match === 'regex' && typeof node.data.customId === 'string') {
        try {
          new RegExp(node.data.customId);
        } catch {
          push('error', 'Invalid regular expression.', 'customId');
        }
      }
      break;
  }
}

function validateNodeSpecific(node: FlowNode, def: BlockDef, push: (sev: GraphIssue['severity'], msg: string, field?: string) => void) {
  if (def.kind === 'trigger') return validateTrigger(node, push);
  switch (node.type) {
    case 'action.show_modal': {
      const fields = Array.isArray(node.data.fields) ? (node.data.fields as Record<string, unknown>[]) : [];
      const ids = new Set<string>();
      for (const f of fields) {
        const id = String(f?.customId ?? '');
        if (id && ids.has(id)) push('error', `Duplicate modal field ID "${id}".`, 'fields');
        ids.add(id);
        if (typeof f?.label === 'string' && f.label.length > 45) push('error', `Modal input label "${f.label.slice(0, 20)}…" exceeds 45 characters.`, 'fields');
      }
      if (typeof node.data.title === 'string' && !hasTemplate(node.data.title) && node.data.title.length > 45) push('error', 'Modal title must be at most 45 characters.', 'title');
      break;
    }
    case 'logic.wait': {
      const d = parseDuration(node.data.duration ?? def.fields[0].default);
      if (d !== null && d > 900) push('error', 'Wait is limited to 15 minutes.', 'duration');
      break;
    }
    case 'text.regex_match':
    case 'text.regex_replace': {
      const p = node.data.pattern;
      if (typeof p === 'string' && !hasTemplate(p)) {
        try {
          new RegExp(p, String(node.data.flags ?? ''));
        } catch {
          push('error', 'Invalid regular expression or flags.', 'pattern');
        }
      }
      break;
    }
  }
}

/**
 * Static validation used by the editor (inline errors) and server (warnings on save):
 * trigger count, unknown block types, required fields (respecting showIf), field formats,
 * dangling edges / unknown handles, unreachable nodes, Discord command naming rules, component limits.
 */
export function validateGraph(graph: FlowGraph): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const nodeById = new Map<string, FlowNode>();

  for (const node of nodes) {
    if (nodeById.has(node.id)) issues.push({ nodeId: node.id, severity: 'error', message: `Duplicate node id "${node.id}".` });
    nodeById.set(node.id, node);
  }

  const triggers = nodes.filter((n) => byType.get(n.type)?.kind === 'trigger');
  if (triggers.length === 0) issues.push({ nodeId: null, severity: 'error', message: 'Add a trigger block — it decides when this flow runs.' });
  if (triggers.length > 1) for (const t of triggers.slice(1)) issues.push({ nodeId: t.id, severity: 'error', message: 'A flow can only have one trigger. Move this to its own flow.' });

  for (const node of nodes) {
    const def = byType.get(node.type);
    if (!def) {
      issues.push({ nodeId: node.id, severity: 'error', message: `Unknown block type "${node.type}".` });
      continue;
    }
    const data = node.data && typeof node.data === 'object' ? node.data : {};
    const push = (severity: GraphIssue['severity'], message: string, field?: string) => issues.push({ nodeId: node.id, field, severity, message });
    validateFields(def.fields, data, push, null, '');
    validateNodeSpecific({ ...node, data }, def, push);
  }

  // edges
  const seenEdge = new Set<string>();
  const out = new Map<string, string[]>();
  for (const e of edges) {
    const src = nodeById.get(e.source);
    const tgt = nodeById.get(e.target);
    if (!src) {
      issues.push({ nodeId: null, severity: 'error', message: `Connection ${e.id} starts at a missing block.` });
      continue;
    }
    if (!tgt) {
      issues.push({ nodeId: e.source, severity: 'error', message: `Connection ${e.id} points to a missing block.` });
      continue;
    }
    const sdef = byType.get(src.type);
    if (sdef && !sdef.outputs.some((h) => h.id === e.sourceHandle))
      issues.push({ nodeId: e.source, severity: 'error', message: `"${sdef.label}" has no output "${e.sourceHandle}".` });
    const tdef = byType.get(tgt.type);
    if (tdef?.kind === 'trigger') issues.push({ nodeId: e.target, severity: 'error', message: 'Triggers cannot have incoming connections.' });
    if (e.source === e.target) issues.push({ nodeId: e.source, severity: 'warning', message: 'This block is connected to itself (the run will loop until the step limit).' });
    const k = `${e.source}:${e.sourceHandle}->${e.target}`;
    if (seenEdge.has(k)) issues.push({ nodeId: e.source, severity: 'warning', message: 'Duplicate connection: the target will run twice.' });
    seenEdge.add(k);
    if (!out.has(e.source)) out.set(e.source, []);
    out.get(e.source)!.push(e.target);
  }

  // reachability from the trigger
  if (triggers.length >= 1) {
    const reached = new Set<string>([triggers[0].id]);
    const stack = [triggers[0].id];
    while (stack.length) {
      const id = stack.pop()!;
      for (const t of out.get(id) ?? []) if (!reached.has(t)) (reached.add(t), stack.push(t));
    }
    for (const node of nodes) {
      if (reached.has(node.id) || triggers.includes(node)) continue;
      if (!byType.has(node.type)) continue;
      issues.push({ nodeId: node.id, severity: 'warning', message: 'This block is not connected to the trigger and will never run.' });
    }
    if (nodes.length > 0 && (out.get(triggers[0].id)?.length ?? 0) === 0 && nodes.length > 1)
      issues.push({ nodeId: triggers[0].id, severity: 'warning', message: 'The trigger is not connected to anything.' });
  }

  return issues;
}
