/* eslint-disable @typescript-eslint/no-explicit-any */
import { formatDuration } from '@genius/shared';
import { getChannel, getMember, requireClient, resolveRole } from '../engine/discord';
import { parseDate } from '../engine/dates';
import { BREAK, BranchFailure, FlowSignal, NodeFailure, STOP } from '../engine/signals';
import { Run } from '../engine/run';
import type { ExecContext, Executor } from '../engine/types';
import { isEmptyValue, looseEquals, stringify, toId, toList, toNumber } from '../engine/values';
import { resolveScopeId, sleep } from './util';

/* ───────── comparisons ───────── */

function cmpOrder(a: unknown, b: unknown): number | null {
  const na = toNumber(a);
  const nb = toNumber(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  if (typeof a === 'string' && typeof b === 'string' && /\d{4}-\d{2}-\d{2}/.test(a) && /\d{4}-\d{2}-\d{2}/.test(b)) {
    const da = parseDate(a);
    const db = parseDate(b);
    if (da && db) return da.getTime() - db.getTime();
  }
  if (a === undefined || a === null || b === undefined || b === null) return null;
  return stringify(a).localeCompare(stringify(b));
}

export function compareValues(left: unknown, op: string, right: unknown, caseSensitive = false): boolean {
  const norm = (v: unknown) => (caseSensitive ? stringify(v) : stringify(v).toLowerCase());
  switch (op) {
    case 'equals':
      return looseEquals(left, right, caseSensitive);
    case 'not_equals':
      return !looseEquals(left, right, caseSensitive);
    case 'contains':
      return Array.isArray(left) ? left.some((x) => looseEquals(x, right, caseSensitive)) : norm(left).includes(norm(right));
    case 'not_contains':
      return !compareValues(left, 'contains', right, caseSensitive);
    case 'starts_with':
      return norm(left).startsWith(norm(right));
    case 'ends_with':
      return norm(left).endsWith(norm(right));
    case 'matches': {
      let re: RegExp;
      try {
        re = new RegExp(stringify(right), caseSensitive ? '' : 'i');
      } catch (e) {
        throw new Error(`Invalid regular expression: ${(e as Error).message}`);
      }
      return re.test(stringify(left));
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const c = cmpOrder(left, right);
      if (c === null) return false;
      return op === 'gt' ? c > 0 : op === 'gte' ? c >= 0 : op === 'lt' ? c < 0 : c <= 0;
    }
    case 'empty':
      return isEmptyValue(left);
    case 'not_empty':
      return !isEmptyValue(left);
    case 'in_list':
      return toList(right).some((x) => looseEquals(left, x, caseSensitive));
    case 'not_in_list':
      return !toList(right).some((x) => looseEquals(left, x, caseSensitive));
    default:
      throw new Error(`Unknown operator "${op}"`);
  }
}

const tf = (b: boolean) => (b ? 'true' : 'false');

/* ───────── cooldown fallback (no database) ───────── */
const memoryCooldowns = new Map<string, number>();

/* ───────── loops ───────── */

async function loop(ctx: ExecContext, items: unknown[], itemVar?: string): Promise<string> {
  const max = ctx.run.services.limits.maxLoopIterations;
  if (items.length > max) throw new Error(`Loop has ${items.length} iterations; the limit is ${max}`);
  const prev = ctx.run.scope.loop;
  ctx.run.enterLoop();
  try {
    for (let i = 0; i < items.length; i++) {
      ctx.run.scope.loop = { index: i, number: i + 1, count: items.length, item: items[i], first: i === 0, last: i === items.length - 1 };
      if (itemVar) ctx.setVar(itemVar, items[i]);
      try {
        await ctx.branch('each');
      } catch (e) {
        if (e === BREAK) break;
        throw e;
      }
    }
  } finally {
    ctx.run.exitLoop();
    ctx.run.scope.loop = prev;
  }
  return 'done';
}

export const LOGIC_EXECUTORS: Record<string, Executor> = {
  /* ───────── conditions ───────── */

  'condition.compare': (ctx) => {
    const conditions = Array.isArray(ctx.raw('conditions')) ? (ctx.raw('conditions') as Record<string, unknown>[]) : [];
    const caseSensitive = ctx.bool('caseSensitive');
    const results = conditions.filter(Boolean).map((c) => {
      const op = String(c.operator ?? 'equals');
      return compareValues(ctx.render(c.left ?? ''), op, ctx.render(c.right ?? ''), caseSensitive);
    });
    if (!results.length) return 'true';
    return tf(ctx.str('match') === 'any' ? results.some(Boolean) : results.every(Boolean));
  },

  'condition.has_role': async (ctx) => {
    const member = await getMember(ctx, 'user');
    const guild = member.guild;
    const roleValues = [ctx.value('role'), ...ctx.list<Record<string, unknown>>('moreRoles').map((r) => r?.role)].filter((v) => !isEmptyValue(v));
    const ids: string[] = [];
    for (const v of roleValues) {
      const id = toId(v);
      if (/^\d{15,22}$/.test(id)) ids.push(id);
      else ids.push((await resolveRole(ctx, v, guild)).id);
    }
    const has = (id: string) => member.roles.cache.has(id);
    return tf(ctx.str('match') === 'all' ? ids.every(has) : ids.some(has));
  },

  'condition.has_permission': async (ctx) => {
    const member = await getMember(ctx, 'user');
    const perms = (Array.isArray(ctx.value('permissions')) ? (ctx.value('permissions') as string[]) : []).filter(Boolean);
    if (!perms.length) return 'true';
    let bits = member.permissions;
    if (ctx.id('channel')) {
      const ch = await getChannel(ctx, 'channel');
      bits = ch.permissionsFor(member);
    }
    if (!bits) return 'false';
    return tf(ctx.str('match') === 'any' ? bits.any(perms) : bits.has(perms));
  },

  'condition.channel_is': async (ctx) => {
    const id = ctx.id('channel');
    const targets = new Set(ctx.list<Record<string, unknown>>('channels').map((c) => toId(c?.channel)).filter(Boolean));
    if (targets.has(id)) return 'true';
    if (!ctx.bool('includeCategory')) return 'false';
    const scopeCh = ctx.run.scope.channel as any;
    let parentId = scopeCh?.id === id ? scopeCh?.parentId : null;
    if (!parentId && ctx.run.services.client) parentId = ctx.run.services.client.channels?.cache?.get(id)?.parentId ?? null;
    return tf(!!parentId && targets.has(parentId));
  },

  'condition.user_is': (ctx) => {
    const id = ctx.id('user');
    return tf(ctx.list<Record<string, unknown>>('users').some((u) => toId(u?.user) === id));
  },

  'condition.is_bot': async (ctx) => {
    const id = ctx.id('user');
    const scopeUser = ctx.run.scope.user as any;
    if (!id || scopeUser?.id === id) return tf(!!scopeUser?.bot);
    const user = await requireClient(ctx).users.fetch(id);
    return tf(!!user.bot);
  },

  'condition.in_dm': (ctx) => tf(!(ctx.run.scope.guild as any)?.id),

  'condition.chance': (ctx) => tf(Math.random() * 100 < Math.max(0, Math.min(100, ctx.num('percent', 50)))),

  'condition.cooldown': (ctx) => {
    const name = ctx.str('name').trim() || 'default';
    const scope = ctx.str('scope') || 'user';
    const seconds = ctx.duration('duration') ?? 30;
    const scopeId = resolveScopeId(ctx, scope);
    const key = `cooldown:${name}`;
    const now = Date.now();
    const kv = ctx.run.services.kv;
    const memKey = `${ctx.run.services.botId}|${scope}|${scopeId}|${key}`;
    const until = kv ? Number(kv.get(scope, scopeId, key).value ?? 0) : (memoryCooldowns.get(memKey) ?? 0);
    if (until > now) {
      const remaining = Math.ceil((until - now) / 1000);
      ctx.output({ remaining, remainingText: formatDuration(remaining), endsAt: Math.ceil(until / 1000) });
      return 'cooldown';
    }
    const next = now + seconds * 1000;
    if (kv) kv.set(scope, scopeId, key, next);
    else memoryCooldowns.set(memKey, next);
    ctx.output({ remaining: 0, remainingText: '0s', endsAt: Math.ceil(next / 1000) });
    return 'ready';
  },

  'condition.switch': (ctx) => {
    const value = ctx.value('value');
    const mode = ctx.str('mode') || 'equals';
    const cs = ctx.bool('caseSensitive');
    const op = mode === 'equals' ? 'equals' : mode === 'contains' ? 'contains' : mode === 'starts_with' ? 'starts_with' : 'matches';
    for (let n = 1; n <= 5; n++) {
      const raw = ctx.raw(`case_${n}`);
      if (raw === undefined || raw === null || raw === '') continue;
      if (compareValues(value, op, ctx.value(`case_${n}`), cs)) return `case_${n}`;
    }
    return 'default';
  },

  /* ───────── logic ───────── */

  'logic.wait': async (ctx) => {
    const s = ctx.duration('duration') ?? 0;
    const max = ctx.run.services.limits.maxWaitSeconds;
    if (s > max) throw new Error(`Wait is limited to ${formatDuration(max)}`);
    if (s > 0) await sleep(s * 1000, ctx.run.signal);
  },

  'logic.repeat': (ctx) => {
    const n = Math.max(0, ctx.int('times', 0));
    return loop(
      ctx,
      Array.from({ length: Math.min(n, ctx.run.services.limits.maxLoopIterations + 1) }, (_, i) => i),
    );
  },

  'logic.for_each': (ctx) => loop(ctx, toList(ctx.value('list')), ctx.varName('itemVar') || undefined),

  'logic.break_loop': () => {
    throw BREAK;
  },

  'logic.stop': () => {
    throw STOP;
  },

  'logic.random_branch': (ctx) => {
    const options: { handle: string; weight: number }[] = [];
    for (let n = 1; n <= 4; n++) {
      const handle = `path_${n}`;
      if (!ctx.hasBranch(handle)) continue;
      const w = Math.max(0, ctx.num(`weight_${n}`, 1));
      if (w > 0) options.push({ handle, weight: w });
    }
    if (!options.length) return 'path_1';
    const total = options.reduce((a, o) => a + o.weight, 0);
    let r = Math.random() * total;
    for (const o of options) {
      r -= o.weight;
      if (r < 0) return o.handle;
    }
    return options[options.length - 1].handle;
  },

  'logic.try': async (ctx) => {
    try {
      await ctx.branch('try');
    } catch (e) {
      if (!(e instanceof BranchFailure)) throw e;
      const f = e.failure;
      ctx.run.scope.error = { message: f.message, code: f.code ?? '', status: f.status ?? null, nodeId: f.nodeId, block: f.label };
      await ctx.branch('catch');
    }
    return 'next';
  },

  'logic.throw_error': (ctx) => {
    throw new Error(ctx.str('message') || 'Error raised by flow');
  },

  'logic.run_flow': async (ctx) => {
    const ref = ctx.str('flow').trim();
    const resolve = ctx.run.services.resolveFlow;
    if (!resolve) throw new Error('Running other flows is not available here');
    const flow = resolve(ref);
    if (!flow) throw new Error(`Flow "${ref}" not found`);
    if (flow.id === ctx.run.flowId && ctx.run.depth >= 1) {
      /* allowed but bounded by maxFlowDepth */
    }
    if (!ctx.bool('wait')) {
      const scope: Record<string, unknown> = {};
      for (const k of ['user', 'member', 'guild', 'channel', 'message', 'option', 'modal', 'event', 'interaction']) scope[k] = ctx.run.scope[k];
      scope.var = JSON.parse(JSON.stringify(ctx.run.vars ?? {}));
      const { interaction: _ix, ...discord } = ctx.run.discord;
      void _ix;
      const child = new Run(ctx.run.services, { flowId: flow.id, flowName: flow.name, graph: flow.graph, scope, discord });
      void child.execute().then((res) => {
        if (!res.ok && res.error) ctx.run.services.log('error', `Flow "${flow.name}" failed at "${res.error.label ?? '?'}": ${res.error.message}`, { flowId: flow.id, nodeId: res.error.nodeId });
      });
      return 'next';
    }
    try {
      await ctx.run.runSubFlow(flow, ctx.bool('shareVariables'));
    } catch (e) {
      if (e instanceof FlowSignal) throw e;
      if (e instanceof NodeFailure) throw new Error(`Flow "${flow.name}" failed at "${e.label}": ${e.message}`);
      throw e;
    }
    return 'next';
  },
};
