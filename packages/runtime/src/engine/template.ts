import { formatDuration, parseTemplate, singleExpression, type TemplateArg, type TemplateExpr } from '@genius/shared';
import { discordTimestamp, formatDate, parseDate, relativeTime } from './dates';
import { getPath, isEmptyValue, isPlainObject, stringify, toBool, toList, toNumber } from './values';

/** Template data: context roots (user, member, guild, var, …). `server` aliases `guild`. */
export type TemplateScope = Record<string, unknown>;

type FilterFn = (value: unknown, args: unknown[]) => unknown;

const num = (v: unknown) => toNumber(v, 0);
const str = (v: unknown) => stringify(v);

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = Math.abs(n) % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function sortList(list: unknown[], by?: string): unknown[] {
  const key = (x: unknown) => (by ? getPath(x, by) : x);
  return [...list].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    const na = toNumber(ka);
    const nb = toNumber(kb);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return str(ka).localeCompare(str(kb));
  });
}

/** Filter implementations. Keep in sync with TEMPLATE_FILTERS in @genius/shared (enforced by a test). */
export const FILTERS: Record<string, FilterFn> = {
  upper: (v) => str(v).toUpperCase(),
  lower: (v) => str(v).toLowerCase(),
  capitalize: (v) => {
    const s = str(v);
    return s.charAt(0).toUpperCase() + s.slice(1);
  },
  title: (v) => str(v).replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()),
  trim: (v) => str(v).trim(),
  truncate: (v, [n = 100, suffix = '…']) => {
    const s = str(v);
    const len = Math.max(0, num(n));
    return s.length > len ? s.slice(0, Math.max(0, len - str(suffix).length)) + str(suffix) : s;
  },
  replace: (v, [from = '', to = '']) => (str(from) ? str(v).split(str(from)).join(str(to)) : str(v)),
  pad_start: (v, [n = 2, ch = ' ']) => str(v).padStart(num(n), str(ch) || ' '),
  pad_end: (v, [n = 2, ch = ' ']) => str(v).padEnd(num(n), str(ch) || ' '),
  escape_markdown: (v) => str(v).replace(/([\\*_`~|>#\-[\]()])/g, '\\$1'),
  url_encode: (v) => encodeURIComponent(str(v)),
  base64: (v) => Buffer.from(str(v), 'utf8').toString('base64'),
  base64_decode: (v) => Buffer.from(str(v), 'base64').toString('utf8'),
  split: (v, [sep = ',']) => (Array.isArray(v) ? v : str(v).split(str(sep).replace(/\\n/g, '\n')).map((s) => s.trim())),
  contains: (v, [needle = '']) =>
    Array.isArray(v) ? v.some((x) => str(x) === str(needle)) : str(v).toLowerCase().includes(str(needle).toLowerCase()),

  default: (v, [fallback = '']) => (isEmptyValue(v) ? fallback : v),
  json: (v) => JSON.stringify(v ?? null),
  pretty: (v) => '```json\n' + JSON.stringify(v ?? null, null, 2) + '\n```',
  parse_json: (v) => {
    if (typeof v !== 'string') return v;
    try {
      return JSON.parse(v);
    } catch {
      return undefined;
    }
  },
  string: (v) => str(v),
  number: (v) => num(v),
  bool: (v) => toBool(v),

  round: (v, [d = 0]) => {
    const f = 10 ** Math.max(0, Math.min(15, num(d)));
    return Math.round(num(v) * f) / f;
  },
  floor: (v) => Math.floor(num(v)),
  ceil: (v) => Math.ceil(num(v)),
  abs: (v) => Math.abs(num(v)),
  plus: (v, [n = 0]) => num(v) + num(n),
  minus: (v, [n = 0]) => num(v) - num(n),
  times: (v, [n = 1]) => num(v) * num(n),
  divide: (v, [n = 1]) => (num(n) === 0 ? 0 : num(v) / num(n)),
  mod: (v, [n = 1]) => (num(n) === 0 ? 0 : num(v) % num(n)),
  format_number: (v, [decimals]) => {
    const opts: Intl.NumberFormatOptions = decimals === undefined ? {} : { minimumFractionDigits: num(decimals), maximumFractionDigits: num(decimals) };
    return new Intl.NumberFormat('en-US', opts).format(num(v));
  },
  ordinal: (v) => ordinal(Math.trunc(num(v))),

  length: (v) => (Array.isArray(v) ? v.length : isPlainObject(v) ? Object.keys(v).length : str(v).length),
  join: (v, [sep = ', ']) => toList(v).map(str).join(str(sep).replace(/\\n/g, '\n')),
  first: (v) => (Array.isArray(v) ? v[0] : str(v).charAt(0)),
  last: (v) => (Array.isArray(v) ? v[v.length - 1] : str(v).slice(-1)),
  at: (v, [i = 0]) => {
    const idx = Math.trunc(num(i));
    if (Array.isArray(v)) return v.at(idx);
    return str(v).at(idx) ?? '';
  },
  slice: (v, [start = 0, end]) => {
    const e = end === undefined ? undefined : num(end);
    return Array.isArray(v) ? v.slice(num(start), e) : str(v).slice(num(start), e);
  },
  reverse: (v) => (Array.isArray(v) ? [...v].reverse() : [...str(v)].reverse().join('')),
  sort: (v, [by]) => sortList(toList(v), by === undefined ? undefined : str(by)),
  unique: (v) => {
    const seen = new Set<string>();
    return toList(v).filter((x) => {
      const k = typeof x === 'object' ? JSON.stringify(x) : str(x);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  },
  map: (v, [prop = '']) => toList(v).map((x) => getPath(x, str(prop))),
  sum: (v) => toList(v).reduce<number>((a, x) => a + num(x), 0),
  random: (v) => {
    const list = toList(v);
    return list.length ? list[Math.floor(Math.random() * list.length)] : '';
  },
  keys: (v) => (isPlainObject(v) ? Object.keys(v) : Array.isArray(v) ? v.map((_, i) => i) : []),
  values: (v) => (isPlainObject(v) ? Object.values(v) : Array.isArray(v) ? v : []),

  mention: (v) => {
    const id = isPlainObject(v) ? str(v.id) : str(v);
    return id ? `<@${id}>` : '';
  },
  channel_mention: (v) => {
    const id = isPlainObject(v) ? str(v.id) : str(v);
    return id ? `<#${id}>` : '';
  },
  role_mention: (v) => {
    const id = isPlainObject(v) ? str(v.id) : str(v);
    return id ? `<@&${id}>` : '';
  },
  timestamp: (v, [style = 'f']) => {
    const d = parseDate(v);
    return d ? discordTimestamp(d, str(style)) : '';
  },

  date: (v, [pattern = 'YYYY-MM-DD HH:mm', tz]) => {
    const d = parseDate(v);
    if (!d) return '';
    try {
      return formatDate(d, str(pattern), tz === undefined ? undefined : str(tz));
    } catch {
      return formatDate(d, str(pattern));
    }
  },
  unix: (v) => {
    const d = parseDate(v);
    return d ? Math.floor(d.getTime() / 1000) : '';
  },
  from_now: (v) => {
    const d = parseDate(v);
    return d ? relativeTime(d) : '';
  },
  duration: (v) => formatDuration(num(v)),
};

function resolveArg(arg: TemplateArg, scope: TemplateScope): unknown {
  if (arg.kind === 'literal') return arg.value;
  return lookup(scope, arg.path);
}

/** Resolve a context path; `server` is an alias of `guild`. */
export function lookup(scope: TemplateScope, path: string[]): unknown {
  if (!path.length) return undefined;
  const [root, ...rest] = path;
  const base = root === 'server' && !(root in scope) ? scope.guild : scope[root];
  return getPath(base, rest);
}

export function evaluateExpression(expr: TemplateExpr, scope: TemplateScope): unknown {
  let value = resolveArg(expr.head, scope);
  for (const f of expr.filters) {
    const fn = FILTERS[f.name];
    if (!fn) continue; // unknown filters are ignored (validateGraph warns)
    try {
      value = fn(value, f.args.map((a) => resolveArg(a, scope)));
    } catch {
      value = undefined;
    }
  }
  return value;
}

/**
 * Render a template string against a scope.
 * - Whole-string single expression → the raw value (object/number/array preserved).
 * - Otherwise expressions are stringified into the text; unresolved paths become ''.
 * - `\{` / `\}` escape literal braces.
 * Non-string input is returned unchanged.
 */
export function renderTemplate(input: unknown, scope: TemplateScope): unknown {
  if (typeof input !== 'string') return input;
  if (!input.includes('{') && !input.includes('\\')) return input;
  const single = singleExpression(input);
  if (single) return evaluateExpression(single, scope);
  let out = '';
  for (const part of parseTemplate(input)) {
    out += part.kind === 'text' ? part.text : stringify(evaluateExpression(part.expr, scope));
  }
  return out;
}

/** Render to a string (always). */
export function renderText(input: unknown, scope: TemplateScope): string {
  return stringify(renderTemplate(input, scope));
}

/** Recursively render every string inside arrays/objects. */
export function renderDeep(input: unknown, scope: TemplateScope): unknown {
  if (typeof input === 'string') return renderTemplate(input, scope);
  if (Array.isArray(input)) return input.map((x) => renderDeep(x, scope));
  if (isPlainObject(input)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) out[k] = renderDeep(v, scope);
    return out;
  }
  return input;
}
