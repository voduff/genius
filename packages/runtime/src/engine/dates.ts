import { parseDuration } from '@genius/shared';

/**
 * Parse many date shapes: Date, ISO text, unix seconds/ms (number or digits), "now", "today", "tomorrow",
 * "yesterday", relative "in 2h" / "2h" / "3 days ago" / "+1d" / "-30m".
 */
export function parseDate(v: unknown, now = Date.now()): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number') return fromEpoch(v);
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (lower === 'now') return new Date(now);
  if (lower === 'today') return startOfUtcDay(now);
  if (lower === 'tomorrow') return new Date(startOfUtcDay(now).getTime() + 86400000);
  if (lower === 'yesterday') return new Date(startOfUtcDay(now).getTime() - 86400000);
  if (/^-?\d+(\.\d+)?$/.test(s)) return fromEpoch(Number(s));
  const discord = s.match(/^<t:(-?\d+)(?::[tTdDfFR])?>$/);
  if (discord) return new Date(Number(discord[1]) * 1000);
  let m = lower.match(/^in\s+(.+)$/);
  if (m) {
    const d = parseDuration(m[1]);
    if (d !== null) return new Date(now + d * 1000);
  }
  m = lower.match(/^(.+?)\s+ago$/);
  if (m) {
    const d = parseDuration(m[1]);
    if (d !== null) return new Date(now - d * 1000);
  }
  m = lower.match(/^([+-])\s*(.+)$/);
  if (m) {
    const d = parseDuration(m[2]);
    if (d !== null) return new Date(now + (m[1] === '-' ? -1 : 1) * d * 1000);
  }
  if (/^\d+(\.\d+)?\s*[a-z]/.test(lower)) {
    const d = parseDuration(lower);
    if (d !== null) return new Date(now + d * 1000);
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}

function fromEpoch(n: number): Date | null {
  if (!Number.isFinite(n)) return null;
  // < 1e11 → seconds (until year 5138), otherwise ms
  return new Date(Math.abs(n) < 1e11 ? n * 1000 : n);
}

function startOfUtcDay(now: number): Date {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

interface Parts {
  year: number;
  month: number; // 1-12
  day: number;
  weekday: number; // 0 = Sunday
  hour: number;
  minute: number;
  second: number;
  offsetMinutes: number;
}

function partsInZone(date: Date, timeZone?: string): Parts {
  if (!timeZone || timeZone.toUpperCase() === 'UTC') {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      weekday: date.getUTCDay(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
      offsetMinutes: 0,
    };
  }
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    weekday: 'short',
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) p[part.type] = part.value;
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const parts = {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    weekday: weekdays.indexOf(p.weekday),
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    second: Number(p.second),
    offsetMinutes: 0,
  };
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  parts.offsetMinutes = Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
  return parts;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n: number, l = 2) => String(n).padStart(l, '0');

/**
 * Format with tokens: YYYY YY MMMM MMM MM M DD D dddd ddd HH H hh h mm m ss s A a Z.
 * Text inside [brackets] is literal.
 */
export function formatDate(date: Date, pattern = 'YYYY-MM-DD HH:mm', timeZone?: string): string {
  const p = partsInZone(date, timeZone || undefined);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const off = p.offsetMinutes;
  const tz = `${off >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  const tokens: Record<string, () => string> = {
    YYYY: () => String(p.year),
    YY: () => pad(p.year % 100),
    MMMM: () => MONTHS[p.month - 1],
    MMM: () => MONTHS[p.month - 1].slice(0, 3),
    MM: () => pad(p.month),
    M: () => String(p.month),
    DD: () => pad(p.day),
    D: () => String(p.day),
    dddd: () => DAYS[p.weekday] ?? '',
    ddd: () => (DAYS[p.weekday] ?? '').slice(0, 3),
    HH: () => pad(p.hour),
    H: () => String(p.hour),
    hh: () => pad(h12),
    h: () => String(h12),
    mm: () => pad(p.minute),
    m: () => String(p.minute),
    ss: () => pad(p.second),
    s: () => String(p.second),
    A: () => (p.hour < 12 ? 'AM' : 'PM'),
    a: () => (p.hour < 12 ? 'am' : 'pm'),
    Z: () => tz,
  };
  return pattern.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|m|ss|s|A|a|Z/g, (tok, literal) =>
    literal !== undefined ? literal : (tokens[tok]?.() ?? tok),
  );
}

/** "3 hours ago" / "in 2 days". */
export function relativeTime(date: Date, now = Date.now(), locale = 'en-US'): string {
  const diff = (date.getTime() - now) / 1000;
  const abs = Math.abs(diff);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
    ['second', 1],
  ];
  let rtf: Intl.RelativeTimeFormat;
  try {
    rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  } catch {
    rtf = new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' });
  }
  for (const [unit, size] of units) {
    if (abs >= size || unit === 'second') return rtf.format(Math.round(diff / size), unit);
  }
  return '';
}

export function discordTimestamp(date: Date, style = 'f'): string {
  const s = /^[tTdDfFR]$/.test(style) ? style : 'f';
  return `<t:${Math.floor(date.getTime() / 1000)}:${s}>`;
}

export function localeFormat(date: Date, kind: 'date' | 'datetime', locale = 'en-US', timeZone?: string): string {
  const opts: Intl.DateTimeFormatOptions = kind === 'date' ? { dateStyle: 'long' } : { dateStyle: 'medium', timeStyle: 'short' };
  try {
    return new Intl.DateTimeFormat(locale || 'en-US', { ...opts, timeZone: timeZone || 'UTC' }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(date);
  }
}
