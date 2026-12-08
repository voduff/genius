/** Value coercion helpers shared by the template renderer and executors. */

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);
}

export function isEmptyValue(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (Array.isArray(v)) return v.length === 0;
  if (isPlainObject(v)) return Object.keys(v).length === 0;
  return false;
}

/** Stringify a value for interpolation into text. Objects with a `mention` render as the mention. */
export function stringify(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map((x) => stringify(x)).join(', ');
  if (isPlainObject(v)) {
    if (typeof v.mention === 'string' && v.mention) return v.mention;
    if (typeof v.text === 'string') return v.text;
    try {
      return JSON.stringify(v);
    } catch {
      return '[object]';
    }
  }
  return String(v);
}

export function toNumber(v: unknown, fallback = NaN): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') {
    const s = v.trim().replace(/,(?=\d{3}\b)/g, '');
    if (s === '') return fallback;
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

export function toBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    return !(s === '' || s === 'false' || s === '0' || s === 'no' || s === 'off' || s === 'null' || s === 'undefined');
  }
  if (Array.isArray(v)) return v.length > 0;
  return v !== null && v !== undefined;
}

/**
 * Interpret a value as a list: arrays as-is, JSON array text, newline-separated or comma-separated text.
 * `separator` forces a split character.
 */
export function toList(v: unknown, separator?: string): unknown[] {
  if (Array.isArray(v)) return v;
  if (v === undefined || v === null || v === '') return [];
  if (isPlainObject(v)) return Object.values(v);
  if (typeof v === 'string') {
    const s = v.trim();
    if (s.startsWith('[') && s.endsWith(']')) {
      try {
        const parsed = JSON.parse(s);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        /* fall through */
      }
    }
    const sep = separator ?? (s.includes('\n') ? '\n' : ',');
    return s
      .split(sep)
      .map((x) => x.trim())
      .filter((x) => x !== '');
  }
  return [v];
}

/** Extract a Discord snowflake from an ID, mention (<@1>, <@!1>, <#1>, <@&1>, <:n:1>), link, or object with id. */
export function toId(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.id === 'string' || typeof o.id === 'number') return String(o.id);
    return '';
  }
  const s = String(v).trim();
  if (/^\d{15,22}$/.test(s)) return s;
  const mention = s.match(/^<(?:@[!&]?|#|a?:[\w~-]+:)(\d{15,22})>$/);
  if (mention) return mention[1];
  const link = s.match(/discord(?:app)?\.com\/channels\/(?:@me|\d+)\/\d+\/(\d+)/);
  if (link) return link[1];
  return s;
}

export function isSnowflake(s: string): boolean {
  return /^\d{15,22}$/.test(s);
}

/** Loose equality used by conditions: numbers compare numerically, otherwise string compare. */
export function looseEquals(a: unknown, b: unknown, caseSensitive = false): boolean {
  if (typeof a === 'boolean' || typeof b === 'boolean') return toBool(a) === toBool(b);
  const na = toNumber(a);
  const nb = toNumber(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && typeof a !== 'object' && typeof b !== 'object') return na === nb;
  let sa = stringify(a);
  let sb = stringify(b);
  if (!caseSensitive) {
    sa = sa.toLowerCase();
    sb = sb.toLowerCase();
  }
  return sa === sb;
}

/** Read a dotted path from a value (numeric segments index arrays; negative indexes count from the end). */
export function getPath(root: unknown, path: string[] | string): unknown {
  const segs = typeof path === 'string' ? (path === '' ? [] : path.split('.')) : path;
  let cur: unknown = root;
  for (const seg of segs) {
    if (cur === undefined || cur === null) return undefined;
    if (Array.isArray(cur)) {
      if (seg === 'length') {
        cur = cur.length;
        continue;
      }
      if (/^-?\d+$/.test(seg)) {
        const i = Number(seg);
        cur = cur[i < 0 ? cur.length + i : i];
        continue;
      }
      if (seg === 'first') {
        cur = cur[0];
        continue;
      }
      if (seg === 'last') {
        cur = cur[cur.length - 1];
        continue;
      }
      return undefined;
    }
    if (typeof cur === 'string') {
      if (seg === 'length') {
        cur = cur.length;
        continue;
      }
      return undefined;
    }
    if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[seg];
      continue;
    }
    return undefined;
  }
  return cur;
}

/** Set a dotted path, creating intermediate objects. Returns the (possibly new) root. */
export function setPath(root: unknown, path: string, value: unknown): Record<string, unknown> {
  const base: Record<string, unknown> = isPlainObject(root) ? root : {};
  const segs = path.split('.').filter(Boolean);
  let cur: Record<string, unknown> = base;
  segs.forEach((seg, i) => {
    if (seg === '__proto__' || seg === 'constructor' || seg === 'prototype') throw new Error(`Invalid property name "${seg}"`);
    if (i === segs.length - 1) cur[seg] = value;
    else {
      if (!isPlainObject(cur[seg]) && !Array.isArray(cur[seg])) cur[seg] = {};
      cur = cur[seg] as Record<string, unknown>;
    }
  });
  return base;
}

/** Parse value text into a typed value: numbers, booleans, JSON objects/arrays; otherwise the string. */
export function autoType(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const s = v.trim();
  if (s === '') return v;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s) && s.length < 16) return Number(s);
  if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) {
    try {
      return JSON.parse(s);
    } catch {
      return v;
    }
  }
  return v;
}

/** Deep clone for JSON-ish values (drops functions). */
export function cloneJson<T>(v: T): T {
  if (v === undefined) return v;
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Convert "\n" escapes typed in single-line inputs into real characters. */
export function unescapeSeparator(s: string): string {
  return s.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
}
