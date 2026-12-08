/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { formatDuration, parseDuration } from '@genius/shared';
import { discordTimestamp, formatDate, localeFormat, parseDate, relativeTime } from '../engine/dates';
import { renderDeep, renderTemplate } from '../engine/template';
import type { ExecContext, Executor } from '../engine/types';
import { autoType, getPath, isEmptyValue, isPlainObject, looseEquals, setPath, stringify, toBool, toList, toNumber, unescapeSeparator } from '../engine/values';
import { HttpError, safeRequest } from '../services/http';
import { evaluateMath } from '../services/math';
import { dbTarget, requireKv, resolveScopeId } from './util';

/* ───────── helpers ───────── */

function requireVarName(ctx: ExecContext, key = 'outputVar'): string {
  const name = ctx.varName(key);
  if (!name) throw new Error('Variable name is required');
  return name;
}

function asList(v: unknown): unknown[] {
  if (Array.isArray(v)) return [...v];
  if (v === undefined || v === null || v === '') return [];
  return toList(v);
}

function sortBy(list: unknown[], by: string, order: string): unknown[] {
  if (order === 'shuffle') {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const key = (x: unknown) => (by ? getPath(x, by) : x);
  const sorted = [...list].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    const na = toNumber(ka);
    const nb = toNumber(kb);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return stringify(ka).localeCompare(stringify(kb));
  });
  return order === 'desc' ? sorted.reverse() : sorted;
}

const finite = (n: number, what: string) => {
  if (!Number.isFinite(n)) throw new Error(`${what} is not a number`);
  return n;
};

function roundTo(n: number, decimals: number, mode = 'round'): number {
  const f = 10 ** Math.max(0, Math.min(15, Math.trunc(decimals)));
  const fn = mode === 'floor' ? Math.floor : mode === 'ceil' ? Math.ceil : mode === 'trunc' ? Math.trunc : Math.round;
  return fn(n * f) / f;
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = Math.abs(n) % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function dateField(ctx: ExecContext, key: string, fallbackNow = true): Date {
  const v = ctx.value(key);
  if (isEmptyValue(v)) {
    if (fallbackNow) return new Date();
    throw new Error(`${key} is required`);
  }
  const d = parseDate(v);
  if (!d) throw new Error(`Invalid date "${stringify(v)}"`);
  return d;
}

function leaderboardMention(scope: string, id: string): string {
  if (scope === 'member' || scope === 'user') return `<@${id}>`;
  if (scope === 'channel') return `<#${id}>`;
  return id;
}

/* ───────── executors ───────── */

export const DATA_EXECUTORS: Record<string, Executor> = {
  /* variables */
  'data.set_variable': (ctx) => {
    const name = requireVarName(ctx);
    const v = ctx.value('value');
    switch (ctx.str('valueType') || 'auto') {
      case 'text':
        ctx.setVar(name, stringify(v));
        break;
      case 'number':
        ctx.setVar(name, finite(toNumber(v), `"${stringify(v)}"`));
        break;
      case 'boolean':
        ctx.setVar(name, toBool(v));
        break;
      case 'json': {
        if (typeof v === 'string') {
          try {
            ctx.setVar(name, JSON.parse(v));
          } catch (e) {
            throw new Error(`Invalid JSON: ${(e as Error).message}`);
          }
        } else ctx.setVar(name, v);
        break;
      }
      default:
        ctx.setVar(name, v === undefined ? '' : v);
    }
  },

  'data.increment': (ctx) => {
    const name = requireVarName(ctx);
    const cur = toNumber(ctx.run.vars[name], 0);
    ctx.setVar(name, cur + ctx.num('amount', 1));
  },

  'data.list_push': (ctx) => {
    const name = requireVarName(ctx);
    const list = asList(ctx.run.vars[name]);
    const item = ctx.value('value');
    if (ctx.bool('unique') && list.some((x) => looseEquals(x, item, true))) return;
    if (ctx.str('position') === 'start') list.unshift(item);
    else list.push(item);
    if (list.length > 10_000) throw new Error('Lists are limited to 10,000 items');
    ctx.setVar(name, list);
  },

  'data.list_remove': (ctx) => {
    const name = requireVarName(ctx);
    let list = asList(ctx.run.vars[name]);
    const mode = ctx.str('mode') || 'value';
    let removed: unknown;
    if (mode === 'value') {
      const v = ctx.value('value');
      removed = list.find((x) => looseEquals(x, v, true));
      list = list.filter((x) => !looseEquals(x, v, true));
    } else if (mode === 'first') removed = list.shift();
    else if (mode === 'last') removed = list.pop();
    else {
      let i = ctx.int('index', 0);
      if (i < 0) i = list.length + i;
      if (i >= 0 && i < list.length) removed = list.splice(i, 1)[0];
    }
    ctx.setVar(name, list);
    const rv = ctx.varName('removedVar');
    if (rv) ctx.setVar(rv, removed ?? null);
  },

  'data.set_property': (ctx) => {
    const name = requireVarName(ctx);
    const path = ctx.str('path').trim();
    if (!path) throw new Error('Property path is required');
    ctx.setVar(name, setPath(isPlainObject(ctx.run.vars[name]) ? ctx.run.vars[name] : {}, path, ctx.value('value')));
  },

  'data.list_sort': (ctx) => {
    ctx.output(sortBy(asList(ctx.value('list')), ctx.str('by').trim(), ctx.str('order') || 'asc'));
  },

  'data.parse_json': (ctx) => {
    const v = ctx.value('text');
    if (typeof v !== 'string') {
      ctx.output(v);
      return;
    }
    try {
      ctx.output(JSON.parse(v));
    } catch (e) {
      throw new Error(`Invalid JSON: ${(e as Error).message}`);
    }
  },

  'data.to_json': (ctx) => {
    ctx.output(JSON.stringify(ctx.value('value') ?? null, null, ctx.bool('pretty') ? 2 : undefined));
  },

  'data.delete_variable': (ctx) => {
    delete ctx.run.vars[requireVarName(ctx)];
  },

  /* database */
  'db.get': (ctx) => {
    const kv = requireKv(ctx);
    const t = dbTarget(ctx);
    const res = kv.get(t.scope, t.scopeId, t.key);
    ctx.output(res.found ? res.value : autoType(ctx.value('default')));
  },

  'db.set': (ctx) => {
    const kv = requireKv(ctx);
    const t = dbTarget(ctx);
    const v = autoType(ctx.value('value'));
    const json = JSON.stringify(v ?? null);
    if (json.length > 256 * 1024) throw new Error('Values are limited to 256 KB');
    kv.set(t.scope, t.scopeId, t.key, v ?? null);
  },

  'db.delete': (ctx) => {
    const t = dbTarget(ctx);
    requireKv(ctx).delete(t.scope, t.scopeId, t.key);
  },

  'db.increment': (ctx) => {
    const t = dbTarget(ctx);
    ctx.output(requireKv(ctx).increment(t.scope, t.scopeId, t.key, finite(ctx.num('amount', 1), 'Amount')));
  },

  'db.decrement': (ctx) => {
    const t = dbTarget(ctx);
    ctx.output(requireKv(ctx).increment(t.scope, t.scopeId, t.key, -finite(ctx.num('amount', 1), 'Amount'), ctx.optNum('min')));
  },

  'db.has': (ctx) => {
    const t = dbTarget(ctx);
    return requireKv(ctx).has(t.scope, t.scopeId, t.key) ? 'true' : 'false';
  },

  'db.push': (ctx) => {
    const t = dbTarget(ctx);
    const item = autoType(ctx.value('value'));
    const unique = ctx.bool('unique');
    const max = ctx.optNum('maxLength');
    const list = requireKv(ctx).update(t.scope, t.scopeId, t.key, (cur) => {
      const l = asList(cur);
      if (!(unique && l.some((x) => looseEquals(x, item, true)))) l.push(item);
      while (max !== undefined && max > 0 && l.length > max) l.shift();
      if (l.length > 10_000) throw new Error('Stored lists are limited to 10,000 items');
      return l;
    });
    ctx.output(list);
  },

  'db.remove_from_list': (ctx) => {
    const t = dbTarget(ctx);
    const byIndex = ctx.str('mode') === 'index';
    const v = autoType(ctx.value('value'));
    const idx = ctx.int('index', 0);
    const list = requireKv(ctx).update(t.scope, t.scopeId, t.key, (cur) => {
      const l = asList(cur);
      if (byIndex) {
        const i = idx < 0 ? l.length + idx : idx;
        if (i >= 0 && i < l.length) l.splice(i, 1);
        return l;
      }
      return l.filter((x) => !looseEquals(x, v, true));
    });
    ctx.output(list);
  },

  'db.leaderboard': (ctx) => {
    const kv = requireKv(ctx);
    const scope = ctx.str('scope') || 'member';
    const key = ctx.str('key').trim();
    if (!key) throw new Error('Key is required');
    let idPrefix = '';
    if (scope === 'member') {
      const g = ctx.id('guild') || (ctx.run.scope.guild as any)?.id;
      if (!g) throw new Error('A member leaderboard needs a server');
      idPrefix = `${g}:`;
    }
    const rows = kv.leaderboard(scope, key, { idPrefix, limit: Math.max(1, Math.min(100, ctx.int('limit', 10))), order: ctx.str('order') === 'asc' ? 'asc' : 'desc' });
    ctx.output(
      rows.map((r, i) => {
        const id = r.scopeId.slice(idPrefix.length);
        return { rank: i + 1, id, value: r.value, mention: leaderboardMention(scope, id) };
      }),
    );
  },

  'db.rank': (ctx) => {
    const kv = requireKv(ctx);
    const scope = ctx.str('scope') === 'user' ? 'user' : 'member';
    const key = ctx.str('key').trim();
    if (!key) throw new Error('Key is required');
    const userId = ctx.id('user') || (ctx.run.scope.user as any)?.id;
    const scopeId = resolveScopeId(ctx, scope, userId);
    const idPrefix = scope === 'member' ? scopeId.split(':')[0] + ':' : '';
    ctx.output(kv.rank(scope, key, scopeId, { idPrefix, order: ctx.str('order') === 'asc' ? 'asc' : 'desc' }));
  },

  'db.list_keys': (ctx) => {
    const kv = requireKv(ctx);
    const scope = ctx.str('scope') || 'guild';
    const scopeId = resolveScopeId(ctx, scope, ctx.str('scopeId'));
    ctx.output(kv.listKeys(scope, scopeId, ctx.str('prefix'), Math.max(1, Math.min(1000, ctx.int('limit', 100)))).map((r) => ({ key: r.key, value: r.value })));
  },

  /* http */
  'action.http_request': async (ctx) => {
    const limits = ctx.run.services.limits;
    const method = (ctx.str('method') || 'GET').toUpperCase();
    const rawUrl = ctx.str('url').trim();
    if (!rawUrl) throw new Error('URL is required');
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new Error(`Invalid URL "${rawUrl}"`);
    }
    for (const kv of ctx.list<{ key?: unknown; value?: unknown }>('query')) {
      const k = stringify(kv?.key).trim();
      if (k) url.searchParams.append(k, stringify(kv?.value));
    }
    const headers: Record<string, string> = {};
    for (const kv of ctx.list<{ key?: unknown; value?: unknown }>('headers')) {
      const k = stringify(kv?.key).trim();
      if (k) headers[k.toLowerCase()] = stringify(kv?.value);
    }
    const auth = ctx.str('auth');
    if (auth === 'bearer') headers.authorization = `Bearer ${ctx.str('token').trim()}`;
    else if (auth === 'basic') headers.authorization = `Basic ${Buffer.from(`${ctx.str('username')}:${ctx.str('password')}`).toString('base64')}`;

    let body: string | undefined;
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const bodyType = ctx.str('bodyType') || 'json';
      if (bodyType === 'form') {
        const form = new URLSearchParams();
        for (const kv of ctx.list<{ key?: unknown; value?: unknown }>('form')) {
          const k = stringify(kv?.key).trim();
          if (k) form.append(k, stringify(kv?.value));
        }
        body = form.toString();
        headers['content-type'] ??= 'application/x-www-form-urlencoded';
      } else {
        const raw = ctx.raw('body');
        if (typeof raw === 'string' && raw.trim()) {
          if (bodyType === 'json') {
            let parsed: unknown;
            let isJson = false;
            try {
              parsed = JSON.parse(raw);
              isJson = true;
            } catch {
              /* templates outside strings — render as text */
            }
            if (isJson) body = JSON.stringify(renderDeep(parsed, ctx.run.scope));
            else {
              const rendered = renderTemplate(raw, ctx.run.scope);
              body = typeof rendered === 'string' ? rendered : JSON.stringify(rendered);
            }
            headers['content-type'] ??= 'application/json';
          } else {
            body = stringify(renderTemplate(raw, ctx.run.scope));
            headers['content-type'] ??= 'text/plain; charset=utf-8';
          }
        }
      }
    }
    const timeoutS = ctx.duration('timeout');
    const timeoutMs = Math.min(limits.httpMaxTimeoutMs, timeoutS ? timeoutS * 1000 : limits.httpDefaultTimeoutMs);
    const res = await safeRequest({
      method,
      url: url.toString(),
      headers,
      body,
      timeoutMs,
      maxBytes: limits.httpMaxBytes,
      allowPrivate: ctx.run.services.allowPrivateHttp,
      signal: ctx.run.signal,
    });
    const text = res.body.toString('utf8');
    const responseType = ctx.str('responseType') || 'auto';
    let data: unknown = text;
    const looksJson = (res.headers['content-type'] ?? '').includes('json') || /^\s*[[{]/.test(text);
    if (responseType === 'json' || (responseType === 'auto' && looksJson && text.trim())) {
      try {
        data = JSON.parse(text);
      } catch (e) {
        if (responseType === 'json') throw new HttpError(`Response is not valid JSON: ${(e as Error).message}`, 'HTTP_JSON', res.status);
      }
    }
    const result = { status: res.status, ok: res.status >= 200 && res.status < 300, statusText: res.statusText, data, headers: res.headers, url: res.url };
    ctx.output(result);
    if (res.status >= 400 && ctx.bool('errorOnStatus')) throw new HttpError(`HTTP ${res.status}${res.statusText ? ' ' + res.statusText : ''}`, 'HTTP_STATUS', res.status);
  },

  /* text */
  'text.replace': (ctx) => {
    const text = ctx.str('text');
    const find = ctx.str('find');
    if (!find) {
      ctx.output(text);
      return;
    }
    const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, (ctx.bool('all') ? 'g' : '') + (ctx.bool('caseSensitive') ? '' : 'i'));
    const replacement = ctx.str('replaceWith');
    ctx.output(text.replace(re, () => replacement));
  },

  'text.regex_match': (ctx) => {
    const text = ctx.str('text');
    let flags = (ctx.str('flags') || '').replace(/[^imsuy]/g, '');
    const all = ctx.bool('all');
    if (all) flags += 'g';
    let re: RegExp;
    try {
      re = new RegExp(ctx.str('pattern'), flags);
    } catch (e) {
      throw new Error(`Invalid regular expression: ${(e as Error).message}`);
    }
    if (text.length > 100_000) throw new Error('Text is too long for regex matching (100k chars)');
    if (all) {
      const matches = [...text.matchAll(re)].slice(0, 1000);
      if (!matches.length) {
        ctx.output({ match: '', groups: [], named: {}, all: [] });
        return 'no_match';
      }
      ctx.output({
        match: matches[0][0],
        groups: matches[0].slice(1),
        named: matches[0].groups ?? {},
        index: matches[0].index,
        all: matches.map((m) => ({ match: m[0], groups: m.slice(1), named: m.groups ?? {}, index: m.index })),
      });
      return 'next';
    }
    const m = text.match(re);
    if (!m) {
      ctx.output({ match: '', groups: [], named: {}, all: [] });
      return 'no_match';
    }
    ctx.output({ match: m[0], groups: m.slice(1), named: m.groups ?? {}, index: m.index, all: [] });
    return 'next';
  },

  'text.regex_replace': (ctx) => {
    let re: RegExp;
    try {
      re = new RegExp(ctx.str('pattern'), (ctx.str('flags') || '').replace(/[^gimsuy]/g, ''));
    } catch (e) {
      throw new Error(`Invalid regular expression: ${(e as Error).message}`);
    }
    ctx.output(ctx.str('text').replace(re, ctx.str('replacement')));
  },

  'text.split': (ctx) => {
    const v = ctx.value('text');
    const sepRaw = ctx.raw('separator');
    const sep = unescapeSeparator(typeof sepRaw === 'string' ? stringify(ctx.value('separator')) : ',');
    let parts = Array.isArray(v) ? v.map(stringify) : stringify(v).split(sep);
    if (ctx.bool('trim')) parts = parts.map((p) => p.trim());
    if (ctx.bool('removeEmpty')) parts = parts.filter((p) => p !== '');
    const limit = ctx.optNum('limit');
    if (limit !== undefined && limit > 0) parts = parts.slice(0, limit);
    ctx.output(parts);
  },

  'text.join': (ctx) => {
    const prop = ctx.str('property').trim();
    const list = asList(ctx.value('list')).map((x) => (prop ? getPath(x, prop) : x));
    ctx.output(list.map(stringify).join(unescapeSeparator(ctx.str('separator'))));
  },

  'text.substring': (ctx) => {
    const text = ctx.str('text');
    const start = ctx.int('start', 0);
    const len = ctx.optNum('length');
    const s = start < 0 ? Math.max(0, text.length + start) : start;
    ctx.output(len === undefined ? text.slice(s) : text.slice(s, s + Math.max(0, len)));
  },

  'text.case': (ctx) => {
    const text = ctx.str('text');
    const words = () => text.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    let out: string;
    switch (ctx.str('mode')) {
      case 'lower':
        out = text.toLowerCase();
        break;
      case 'title':
        out = text.replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
        break;
      case 'capitalize':
        out = text.charAt(0).toUpperCase() + text.slice(1);
        break;
      case 'camel':
        out = words()
          .map((w, i) => (i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
          .join('');
        break;
      case 'snake':
        out = words().map((w) => w.toLowerCase()).join('_');
        break;
      case 'kebab':
        out = words().map((w) => w.toLowerCase()).join('-');
        break;
      default:
        out = text.toUpperCase();
    }
    ctx.output(out);
  },

  'text.trim': (ctx) => {
    const text = ctx.str('text');
    const mode = ctx.str('mode');
    ctx.output(mode === 'start' ? text.trimStart() : mode === 'end' ? text.trimEnd() : text.trim());
  },

  'text.length': (ctx) => {
    const v = ctx.value('text');
    const mode = ctx.str('mode') || 'chars';
    if (Array.isArray(v)) return void ctx.output(v.length);
    const text = stringify(v);
    if (mode === 'words') ctx.output(text.trim() ? text.trim().split(/\s+/).length : 0);
    else if (mode === 'lines') ctx.output(text ? text.split(/\r?\n/).length : 0);
    else ctx.output([...text].length);
  },

  'text.truncate': (ctx) => {
    const text = ctx.str('text');
    const max = Math.max(1, ctx.int('length', 100));
    const suffix = ctx.str('suffix');
    ctx.output(text.length > max ? text.slice(0, Math.max(0, max - suffix.length)) + suffix : text);
  },

  'text.random_choice': (ctx) => {
    const v = ctx.value('options');
    const list = Array.isArray(v) ? v : stringify(v).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    ctx.output(list.length ? list[randomInt(list.length)] : '');
  },

  'text.random_string': (ctx) => {
    const mode = ctx.str('mode') || 'alphanumeric';
    if (mode === 'uuid') return void ctx.output(randomUUID());
    const len = Math.max(1, Math.min(256, ctx.int('length', 8)));
    if (mode === 'hex') return void ctx.output(randomBytes(Math.ceil(len / 2)).toString('hex').slice(0, len));
    const chars = mode === 'digits' ? '0123456789' : mode === 'letters' ? 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ' : 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let out = '';
    for (let i = 0; i < len; i++) out += chars[randomInt(chars.length)];
    ctx.output(out);
  },

  'text.format_number': (ctx) => {
    const n = finite(toNumber(ctx.value('number')), `"${ctx.str('number')}"`);
    const style = ctx.str('style') || 'decimal';
    if (style === 'ordinal') return void ctx.output(ordinal(Math.trunc(n)));
    const decimals = ctx.optNum('decimals');
    const opts: Intl.NumberFormatOptions = {};
    if (decimals !== undefined) {
      opts.minimumFractionDigits = decimals;
      opts.maximumFractionDigits = decimals;
    }
    if (style === 'compact') opts.notation = 'compact';
    if (style === 'percent') opts.style = 'percent';
    if (style === 'currency') {
      opts.style = 'currency';
      opts.currency = (ctx.str('currency') || 'USD').toUpperCase();
    }
    let fmt: Intl.NumberFormat;
    try {
      fmt = new Intl.NumberFormat(ctx.str('locale') || 'en-US', opts);
    } catch (e) {
      throw new Error(`Cannot format number: ${(e as Error).message}`);
    }
    ctx.output(fmt.format(n));
  },

  'text.pad': (ctx) => {
    const text = ctx.str('text');
    const len = Math.max(0, Math.min(2000, ctx.int('length', 3)));
    const ch = ctx.str('char') || ' ';
    ctx.output(ctx.str('side') === 'end' ? text.padEnd(len, ch) : text.padStart(len, ch));
  },

  'text.url_encode': (ctx) => {
    const text = ctx.str('text');
    if (ctx.str('mode') === 'decode') {
      try {
        ctx.output(decodeURIComponent(text.replace(/\+/g, ' ')));
      } catch {
        throw new Error('Text is not valid URL-encoded data');
      }
    } else ctx.output(encodeURIComponent(text));
  },

  'text.base64': (ctx) => {
    const text = ctx.str('text');
    if (ctx.str('mode') === 'decode') {
      if (!/^[A-Za-z0-9+/=_-\s]*$/.test(text)) throw new Error('Text is not valid Base64');
      ctx.output(Buffer.from(text, 'base64').toString('utf8'));
    } else ctx.output(Buffer.from(text, 'utf8').toString('base64'));
  },

  /* math */
  'math.evaluate': (ctx) => {
    let result = evaluateMath(ctx.str('expression'));
    const precision = ctx.optNum('precision');
    if (typeof result === 'number' && precision !== undefined) result = roundTo(result, precision);
    ctx.output(result);
  },

  'math.random': (ctx) => {
    let min = ctx.num('min', 1);
    let max = ctx.num('max', 100);
    if (min > max) [min, max] = [max, min];
    if (ctx.bool('integer')) {
      const lo = Math.ceil(min);
      const hi = Math.floor(max);
      if (hi < lo) throw new Error('No whole number between min and max');
      ctx.output(lo + randomInt(hi - lo + 1));
    } else ctx.output(min + Math.random() * (max - min));
  },

  'math.round': (ctx) => {
    const n = finite(toNumber(ctx.value('value')), `"${ctx.str('value')}"`);
    ctx.output(roundTo(n, ctx.int('decimals', 0), ctx.str('mode') || 'round'));
  },

  'math.aggregate': (ctx) => {
    const prop = ctx.str('property').trim();
    const nums = asList(ctx.value('values'))
      .map((x) => toNumber(prop ? getPath(x, prop) : x))
      .filter((n) => !Number.isNaN(n));
    const mode = ctx.str('mode') || 'max';
    if (!nums.length) return void ctx.output(mode === 'sum' ? 0 : null);
    const sum = nums.reduce((a, b) => a + b, 0);
    ctx.output(mode === 'min' ? Math.min(...nums) : mode === 'sum' ? sum : mode === 'avg' ? sum / nums.length : Math.max(...nums));
  },

  'math.clamp': (ctx) => {
    const n = finite(toNumber(ctx.value('value')), `"${ctx.str('value')}"`);
    const min = ctx.num('min', 0);
    const max = ctx.num('max', 100);
    ctx.output(Math.min(Math.max(n, Math.min(min, max)), Math.max(min, max)));
  },

  /* time */
  'time.now': (ctx) => {
    const d = new Date();
    const f = ctx.str('format');
    ctx.output(f === 'unix' ? Math.floor(d.getTime() / 1000) : f === 'ms' ? d.getTime() : d.toISOString());
  },

  'time.format': (ctx) => {
    const d = dateField(ctx, 'date');
    const tz = ctx.str('timezone').trim() || undefined;
    const locale = ctx.str('locale') || 'en-US';
    let out: string;
    try {
      switch (ctx.str('format') || 'custom') {
        case 'iso':
          out = d.toISOString();
          break;
        case 'date':
          out = localeFormat(d, 'date', locale, tz);
          break;
        case 'datetime':
          out = localeFormat(d, 'datetime', locale, tz);
          break;
        case 'relative':
          out = relativeTime(d, Date.now(), locale);
          break;
        case 'discord':
          out = discordTimestamp(d, ctx.str('discordStyle') || 'f');
          break;
        default:
          out = formatDate(d, ctx.str('pattern') || 'YYYY-MM-DD HH:mm', tz);
      }
    } catch (e) {
      throw new Error(`Cannot format date: ${(e as Error).message}`);
    }
    ctx.output(out);
  },

  'time.add': (ctx) => {
    const d = dateField(ctx, 'date');
    const secs = ctx.duration('amount') ?? 0;
    const sign = ctx.str('operation') === 'subtract' ? -1 : 1;
    ctx.output(new Date(d.getTime() + sign * secs * 1000).toISOString());
  },

  'time.difference': (ctx) => {
    const from = dateField(ctx, 'from', false);
    const to = dateField(ctx, 'to');
    const secs = (to.getTime() - from.getTime()) / 1000;
    const unit = ctx.str('unit') || 'seconds';
    const div: Record<string, number> = { seconds: 1, minutes: 60, hours: 3600, days: 86400, weeks: 604800 };
    if (unit === 'human') ctx.output((secs < 0 ? '-' : '') + formatDuration(Math.abs(secs)));
    else ctx.output(Math.floor((secs / (div[unit] ?? 1)) * 100) / 100);
  },

  'time.parse': (ctx) => {
    const d = parseDate(ctx.value('text'));
    if (!d) throw new Error(`Could not understand the date "${ctx.str('text')}"`);
    ctx.output({ iso: d.toISOString(), unix: Math.floor(d.getTime() / 1000), ms: d.getTime() });
  },

  'time.format_duration': (ctx) => {
    const mode = ctx.str('mode') || 'format';
    const v = ctx.value('value');
    if (mode === 'parse') {
      const s = parseDuration(typeof v === 'number' ? v : stringify(v));
      if (s === null) throw new Error(`Invalid duration "${stringify(v)}"`);
      ctx.output(s);
      return;
    }
    const n = toNumber(v);
    const secs = Number.isNaN(n) ? parseDuration(stringify(v)) : n;
    if (secs === null || Number.isNaN(secs)) throw new Error(`"${stringify(v)}" is not a number of seconds`);
    ctx.output(formatDuration(secs, mode === 'long'));
  },
};

