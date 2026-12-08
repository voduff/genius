import type { BlockDef, ComponentRowValue, EmbedValue, FieldDef, ShowIf } from '@genius/shared';

export function isEmptyValue(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.keys(v as object).length === 0;
  return false;
}

function siblingValue(obj: Record<string, unknown>, key: string, fields: FieldDef[]): unknown {
  const v = obj?.[key];
  if (v !== undefined) return v;
  return fields.find((f) => f.key === key)?.default;
}

function matchOne(cond: ShowIf, obj: Record<string, unknown>, fields: FieldDef[]): boolean {
  const v = siblingValue(obj, cond.field, fields);
  if ('equals' in cond && cond.equals !== undefined && v !== cond.equals) return false;
  if ('notEquals' in cond && cond.notEquals !== undefined && v === cond.notEquals) return false;
  if (cond.in && !cond.in.includes(v)) return false;
  if (cond.truthy === true && (isEmptyValue(v) || v === false)) return false;
  if (cond.truthy === false && !(isEmptyValue(v) || v === false)) return false;
  return true;
}

/** Evaluate FieldDef.showIf against the sibling object (same object level). */
export function isFieldVisible(field: FieldDef, obj: Record<string, unknown>, fields: FieldDef[]): boolean {
  if (!field.showIf) return true;
  const conds = Array.isArray(field.showIf) ? field.showIf : [field.showIf];
  return conds.every((c) => matchOne(c, obj ?? {}, fields));
}

export function fieldValue(field: FieldDef, obj: Record<string, unknown>): unknown {
  const v = obj?.[field.key];
  return v === undefined ? field.default : v;
}

/** Short display string for a configured value (used by node summaries). */
export function displayValue(field: FieldDef, v: unknown): string | null {
  if (isEmptyValue(v)) return null;
  switch (field.type) {
    case 'select':
      return field.options?.find((o) => o.value === v)?.label ?? String(v);
    case 'multiselect':
      return (v as string[]).map((x) => field.options?.find((o) => o.value === x)?.label ?? x).join(', ');
    case 'boolean':
      return v ? 'Yes' : null;
    case 'permissions':
      return (v as string[]).join(', ');
    case 'keyvalue':
      return `${(v as unknown[]).length} ${(v as unknown[]).length === 1 ? 'entry' : 'entries'}`;
    case 'list': {
      const n = (v as unknown[]).length;
      const noun = (field.itemLabel?.replace(/^add\s+/i, '') || 'item').toLowerCase();
      return `${n} ${n === 1 ? noun : noun.endsWith('s') ? noun : noun + 's'}`;
    }
    case 'embed': {
      const e = v as EmbedValue;
      return e.title || e.description || e.author?.name || 'Embed';
    }
    case 'components': {
      const rows = v as ComponentRowValue[];
      const comps = rows.flatMap((r) => r.components ?? []);
      const b = comps.filter((c) => c.kind === 'button').length;
      const s = comps.length - b;
      return [b && `${b} button${b > 1 ? 's' : ''}`, s && `${s} menu${s > 1 ? 's' : ''}`].filter(Boolean).join(', ') || null;
    }
    case 'variable':
      return `→ var.${String(v)}`;
    default:
      if (typeof v === 'object') return null;
      return String(v);
  }
}

export interface SummaryLine {
  key: string;
  /** Short qualifier shown before the value when the value alone would be ambiguous (selects, IDs, durations…). */
  label?: string;
  text: string;
  mono?: boolean;
}

/** Field types whose value reads fine on its own (no qualifier needed). */
const SELF_EXPLANATORY = new Set(['text', 'textarea', 'code', 'variable', 'list', 'embed', 'components']);
const CONTENT_TYPES = new Set(['text', 'textarea', 'code']);

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** Lists of small items (conditions, embeds…) read better as their first item than as "1 item". */
function listPreview(field: FieldDef, items: unknown[]): string | null {
  const fields = field.itemFields ?? [];
  const first = items[0];
  if (first && typeof first === 'object' && fields.length > 0 && fields.length <= 3) {
    const obj = first as Record<string, unknown>;
    const parts: string[] = [];
    for (const f of fields) {
      if (f.type === 'boolean' || !isFieldVisible(f, obj, fields)) continue;
      const s = displayValue(f, fieldValue(f, obj));
      if (s) parts.push(s);
    }
    if (parts.length) return parts.join(' ') + (items.length > 1 ? `  +${items.length - 1}` : '');
  }
  return displayValue(field, items);
}

/**
 * At most `max` short lines of *meaningful* configuration for a node: values the user actually set
 * (empty values and values still at the field default are skipped), main content first.
 * Returns [] when nothing is configured — the node then shows no summary at all.
 */
export function summarize(def: BlockDef, values: Record<string, unknown>, max = 2): SummaryLine[] {
  const found: { f: FieldDef; text: string; i: number }[] = [];
  def.fields.forEach((f, i) => {
    if (f.advanced || f.type === 'boolean' || !isFieldVisible(f, values, def.fields)) return;
    const v = values[f.key];
    if (isEmptyValue(v)) return;
    if (f.default !== undefined && sameValue(v, f.default)) return;
    const raw = f.type === 'list' && Array.isArray(v) ? listPreview(f, v) : displayValue(f, v);
    const text = raw?.replace(/\s+/g, ' ').trim();
    if (text) found.push({ f, text: text.length > 140 ? `${text.slice(0, 140)}…` : text, i });
  });
  const rank = (f: FieldDef) => (f.required ? 0 : CONTENT_TYPES.has(f.type) ? 1 : 2);
  found.sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i);
  return found.slice(0, max).map(({ f, text }) => ({
    key: f.key,
    label: SELF_EXPLANATORY.has(f.type) ? undefined : f.label,
    text: def.type === 'trigger.slash_command' && f.key === 'name' ? `/${text}` : text,
    mono: f.type === 'code' || f.type === 'variable',
  }));
}

export const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/** Parse a duration like "1h30m", "10m", "45" (seconds) to seconds; null when not literal. */
export function parseDuration(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const re = /(\d+(?:\.\d+)?)\s*(w|d|h|m|s|ms)/g;
  let total = 0;
  let consumed = '';
  let m: RegExpExecArray | null;
  const mult: Record<string, number> = { w: 604800, d: 86400, h: 3600, m: 60, s: 1, ms: 0.001 };
  while ((m = re.exec(s))) {
    total += Number(m[1]) * mult[m[2]];
    consumed += m[0];
  }
  if (!consumed || consumed.replace(/\s/g, '') !== s.replace(/\s/g, '')) return null;
  return total;
}

export function formatSeconds(sec: number): string {
  if (sec < 1) return `${Math.round(sec * 1000)}ms`;
  const parts: string[] = [];
  let r = Math.round(sec);
  const units: [string, number][] = [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]];
  for (const [u, n] of units) {
    if (r >= n) {
      parts.push(`${Math.floor(r / n)}${u}`);
      r %= n;
    }
  }
  return parts.join(' ') || '0s';
}

/** Coerce number field input: numeric strings → number, everything else stays string. */
export function coerceNumberInput(raw: string): number | string | undefined {
  if (raw.trim() === '') return undefined;
  if (/^-?\d+(\.\d+)?$/.test(raw.trim())) return Number(raw.trim());
  return raw;
}
