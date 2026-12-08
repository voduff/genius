/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ExecContext } from '../engine/types';
import type { BuiltPayload } from '../engine/payload';
import { serializeMessage } from '../engine/serialize';
import { toId } from '../engine/values';
import type { KvStore } from '../services/kv';

export function sentInfo(msg: any): Record<string, unknown> {
  if (!msg) return { id: null };
  const base = serializeMessage(msg);
  return { ...base, id: msg.id ?? null, url: base.url ?? null, channelId: msg.channelId ?? msg.channel_id ?? null };
}

/**
 * "Reply" semantics: answer the current interaction, else reply to the triggering message,
 * else send to the current channel.
 */
export async function replyInContext(ctx: ExecContext, payload: BuiltPayload, ephemeral: boolean): Promise<any> {
  const run = ctx.run;
  if (run.responder) return run.responder.reply(payload as Record<string, unknown>, ephemeral);
  const msg = run.discord.message;
  if (msg && typeof msg.reply === 'function' && !msg.partial) return msg.reply(payload);
  const ch = run.discord.channel;
  if (ch && typeof ch.send === 'function') return ch.send(payload);
  throw new Error('Nothing to reply to here (no interaction, message or channel). Choose "Specific channel" instead.');
}

/** Delete a message later without blocking the flow. */
export function deleteLater(ctx: ExecContext, msg: any, seconds: number | null) {
  if (!msg || !seconds || seconds <= 0) return;
  const ms = Math.min(seconds, 24 * 3600) * 1000;
  const t = setTimeout(() => {
    Promise.resolve(typeof msg.delete === 'function' ? msg.delete() : null).catch((e: Error) => ctx.run.log('debug', `Delayed delete failed: ${e.message}`, ctx.node.id));
  }, ms);
  t.unref?.();
}

export function requireKv(ctx: ExecContext): KvStore {
  const kv = ctx.run.services.kv;
  if (!kv) throw new Error('The bot database is not available');
  return kv;
}

/** Resolve the scope id for a database block (`scope` + optional `scopeId` override). */
export function resolveScopeId(ctx: ExecContext, scope: string, override?: string): string {
  const s = ctx.run.scope as any;
  const ov = toId(override ?? '');
  switch (scope) {
    case 'global':
      return '';
    case 'guild': {
      const id = ov || s.guild?.id;
      if (!id) throw new Error('Server-scoped data needs a server (this run has none).');
      return String(id);
    }
    case 'user': {
      const id = ov || s.user?.id;
      if (!id) throw new Error('User-scoped data needs a user (this run has none).');
      return String(id);
    }
    case 'member': {
      const g = s.guild?.id;
      const u = ov || s.user?.id;
      if (!g || !u) throw new Error('Member-scoped data needs a server and a user (this run has none).');
      return `${g}:${u}`;
    }
    case 'channel': {
      const id = ov || s.channel?.id;
      if (!id) throw new Error('Channel-scoped data needs a channel (this run has none).');
      return String(id);
    }
    default:
      throw new Error(`Unknown scope "${scope}"`);
  }
}

export function dbTarget(ctx: ExecContext): { scope: string; scopeId: string; key: string } {
  const scope = ctx.str('scope') || 'global';
  const override = ctx.def.fields.some((f) => f.key === 'scopeId') ? ctx.str('scopeId') : '';
  const key = ctx.str('key').trim();
  if (!key) throw new Error('Key is required');
  if (key.length > 200) throw new Error('Key is too long (max 200 characters)');
  return { scope, scopeId: resolveScopeId(ctx, scope, override), key };
}

/** Abortable sleep (rejects when the run is cancelled). */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('aborted'));
    const t = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new Error('aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Clamp a collector/wait timeout to the run limit; returns ms. */
export function waitMs(ctx: ExecContext, seconds: number | null, fallback: number): number {
  const max = ctx.run.services.limits.maxWaitSeconds;
  const s = seconds === null ? fallback : seconds;
  return Math.max(1, Math.min(max, s)) * 1000;
}
