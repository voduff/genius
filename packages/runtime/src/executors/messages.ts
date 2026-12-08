/* eslint-disable @typescript-eslint/no-explicit-any */
import { getMessage, getTextChannel, getUser, reactionIdentifier, reason } from '../engine/discord';
import { buildPayload, toApiComponents } from '../engine/payload';
import { serializeMessage } from '../engine/serialize';
import type { Executor } from '../engine/types';
import { stringify, toId } from '../engine/values';
import { deleteLater, replyInContext, sentInfo, waitMs } from './util';

function requireResponder(ctx: Parameters<Executor>[0]) {
  const r = ctx.run.responder;
  if (!r) throw new Error('This block only works in flows started by an interaction (slash command, button, select menu, modal).');
  return r;
}

export const MESSAGE_EXECUTORS: Record<string, Executor> = {
  'action.send_message': async (ctx) => {
    const target = ctx.str('target') || 'reply';
    const payload = await buildPayload(ctx);
    let msg: any;
    if (target === 'channel') {
      const ch = await getTextChannel(ctx, 'channel');
      const replyTo = ctx.id('replyTo');
      msg = await ch.send(replyTo ? { ...payload, reply: { messageReference: replyTo, failIfNotExists: false } } : payload);
    } else if (target === 'dm') {
      const user = await getUser(ctx, 'user');
      msg = await user.send(payload);
    } else {
      msg = await replyInContext(ctx, payload, ctx.bool('ephemeral'));
    }
    ctx.output(sentInfo(msg));
    deleteLater(ctx, msg, ctx.duration('deleteAfter'));
  },

  'action.reply_message': async (ctx) => {
    const msg = await getMessage(ctx);
    const payload = await buildPayload(ctx);
    payload.allowedMentions = { ...(payload.allowedMentions ?? { parse: ['users', 'roles'] }), repliedUser: ctx.bool('mentionAuthor') };
    const sent = await msg.reply(payload);
    ctx.output(sentInfo(sent));
  },

  'action.edit_message': async (ctx) => {
    const msg = await getMessage(ctx);
    const payload = await buildPayload(ctx, { edit: true });
    if (!Object.keys(payload).length) throw new Error('Nothing to change — fill content, embeds or components.');
    await msg.edit(payload);
  },

  'action.delete_message': async (ctx) => {
    const msg = await getMessage(ctx);
    const delay = ctx.duration('delay') ?? 0;
    if (delay > 0) deleteLater(ctx, msg, delay);
    else await msg.delete();
  },

  'action.purge_messages': async (ctx) => {
    const ch = await getTextChannel(ctx, 'channel');
    if (typeof ch.bulkDelete !== 'function') throw new Error('Bulk delete is only available in server text channels');
    const amount = Math.max(1, Math.min(1000, ctx.int('amount', 50)));
    const fromUser = ctx.id('fromUser');
    const botsOnly = ctx.bool('botsOnly');
    const contains = ctx.str('contains').toLowerCase();
    const withAttachments = ctx.bool('withAttachments');
    const includePinned = ctx.bool('includePinned');
    const cutoff = Date.now() - 14 * 24 * 3600 * 1000 + 60_000;
    let scanned = 0;
    let deleted = 0;
    let before: string | undefined;
    while (scanned < amount) {
      const batch = await ch.messages.fetch({ limit: Math.min(100, amount - scanned), ...(before ? { before } : {}) });
      if (!batch.size) break;
      scanned += batch.size;
      before = batch.last()?.id;
      const toDelete = [...batch.values()].filter((m: any) => {
        if (m.createdTimestamp < cutoff) return false;
        if (!includePinned && m.pinned) return false;
        if (fromUser && m.author?.id !== fromUser) return false;
        if (botsOnly && !m.author?.bot) return false;
        if (contains && !String(m.content ?? '').toLowerCase().includes(contains)) return false;
        if (withAttachments && !m.attachments?.size) return false;
        return true;
      });
      if (toDelete.length === 1) {
        await toDelete[0].delete();
        deleted += 1;
      } else if (toDelete.length > 1) {
        const res = await ch.bulkDelete(toDelete, true);
        deleted += res?.size ?? toDelete.length;
      }
      if (batch.size < 100 || (batch.last()?.createdTimestamp ?? 0) < cutoff) break;
    }
    ctx.output(deleted);
  },

  'action.pin_message': async (ctx) => {
    const msg = await getMessage(ctx);
    await msg.pin(reason(ctx));
  },

  'action.unpin_message': async (ctx) => {
    const msg = await getMessage(ctx);
    await msg.unpin(reason(ctx));
  },

  'action.react': async (ctx) => {
    const msg = await getMessage(ctx);
    const emojis = ctx.str('emoji').trim().split(/\s+/).filter(Boolean);
    if (!emojis.length) throw new Error('Emoji is required');
    for (const e of emojis.slice(0, 20)) await msg.react(reactionIdentifier(e));
  },

  'action.remove_reaction': async (ctx) => {
    const msg = await getMessage(ctx);
    const mode = ctx.str('mode') || 'user';
    if (mode === 'all') {
      await msg.reactions.removeAll();
      return;
    }
    const ident = reactionIdentifier(ctx.str('emoji'));
    const id = ident.includes(':') ? ident.split(':').pop()! : ident;
    const reaction = msg.reactions.resolve(id) ?? msg.reactions.cache.find((r: any) => r.emoji?.name === ident || r.emoji?.id === id);
    if (!reaction) return; // nothing to remove
    if (mode === 'emoji') await reaction.remove();
    else {
      const userId = ctx.id('user') || (ctx.run.scope.user as any)?.id;
      await reaction.users.remove(userId);
    }
  },

  'action.fetch_message': async (ctx) => {
    const msg = await getMessage(ctx);
    ctx.output(serializeMessage(msg));
  },

  'action.fetch_messages': async (ctx) => {
    const ch = await getTextChannel(ctx, 'channel');
    const limit = Math.max(1, Math.min(100, ctx.int('limit', 10)));
    const before = ctx.id('before');
    const res = await ch.messages.fetch({ limit, ...(before ? { before } : {}) });
    ctx.output([...res.values()].map(serializeMessage));
  },

  'action.crosspost_message': async (ctx) => {
    const msg = await getMessage(ctx);
    await msg.crosspost();
  },

  'action.typing': async (ctx) => {
    const ch = await getTextChannel(ctx, 'channel');
    await ch.sendTyping();
  },

  'action.dm_user': async (ctx) => {
    const user = await getUser(ctx, 'user');
    const payload = await buildPayload(ctx);
    const msg = await user.send(payload);
    ctx.output(sentInfo(msg));
  },

  /* ───────── interactions ───────── */

  'action.defer_reply': async (ctx) => {
    const r = requireResponder(ctx);
    await r.defer(ctx.str('mode') === 'update' ? 'update' : 'reply', ctx.bool('ephemeral'));
  },

  'action.follow_up': async (ctx) => {
    const r = requireResponder(ctx);
    const payload = await buildPayload(ctx);
    const msg = await r.followUp(payload as Record<string, unknown>, ctx.bool('ephemeral'));
    ctx.output(sentInfo(msg));
  },

  'action.edit_reply': async (ctx) => {
    const r = requireResponder(ctx);
    const payload = await buildPayload(ctx, { edit: true });
    if (!Object.keys(payload).length) throw new Error('Nothing to change — fill content, embeds or components.');
    const { flags: _f, ...rest } = payload;
    void _f;
    await r.editReply(rest);
  },

  'action.delete_reply': async (ctx) => {
    const r = requireResponder(ctx);
    const delay = ctx.duration('delay') ?? 0;
    if (delay > 0) {
      const t = setTimeout(() => r.deleteReply().catch(() => undefined), Math.min(delay, 900) * 1000);
      t.unref?.();
    } else await r.deleteReply();
  },

  'action.show_modal': async (ctx) => {
    const r = requireResponder(ctx);
    const baseId = (ctx.str('customId').trim() || 'modal').slice(0, 80);
    const wait = ctx.bool('waitForSubmit');
    const customId = wait ? `${baseId}::${ctx.run.id}${Math.floor(Math.random() * 1e4)}` : baseId;
    const fields = ctx.list<Record<string, unknown>>('fields').slice(0, 5);
    if (!fields.length) throw new Error('A modal needs at least one input');
    const modal = {
      title: (ctx.str('title').trim() || 'Form').slice(0, 45),
      custom_id: customId,
      components: fields.map((f, i) => {
        const input: Record<string, unknown> = {
          type: 4,
          custom_id: (stringify(f.customId).trim() || `field_${i + 1}`).slice(0, 100),
          label: (stringify(f.label).trim() || `Field ${i + 1}`).slice(0, 45),
          style: f.style === 'paragraph' ? 2 : 1,
          required: f.required === undefined ? true : !!f.required && f.required !== 'false',
        };
        if (stringify(f.placeholder).trim()) input.placeholder = stringify(f.placeholder).slice(0, 100);
        if (stringify(f.value).trim()) input.value = stringify(f.value).slice(0, 4000);
        const min = Number(f.minLength);
        const max = Number(f.maxLength);
        if (f.minLength !== '' && f.minLength !== undefined && Number.isFinite(min)) input.min_length = Math.max(0, Math.min(4000, min));
        if (f.maxLength !== '' && f.maxLength !== undefined && Number.isFinite(max)) input.max_length = Math.max(1, Math.min(4000, max));
        return { type: 1, components: [input] };
      }),
    };
    await r.showModal(modal);
    if (!wait) return;
    const collectors = ctx.run.services.collectors;
    if (!collectors) throw new Error('Waiting for modal submissions is not available');
    const userId = String((ctx.run.scope.user as any)?.id ?? '');
    const submitted = await collectors.waitForModal({ customId, userId, timeoutMs: waitMs(ctx, ctx.duration('timeout'), 600), signal: ctx.run.signal });
    if (!submitted) return 'timeout';
    ctx.run.scope.modal = modalValues(submitted);
    ctx.run.setInteraction(submitted, { mode: 'reply', ephemeral: false });
    return 'next';
  },

  'action.update_message': async (ctx) => {
    const r = requireResponder(ctx);
    const payload = await buildPayload(ctx, { edit: true });
    if (ctx.bool('removeComponents')) payload.components = [];
    const { flags: _f, ...rest } = payload;
    void _f;
    await r.update(rest);
  },

  'action.wait_for_component': async (ctx) => {
    const collectors = ctx.run.services.collectors;
    if (!collectors) throw new Error('Collectors are not available');
    const messageId = toId(ctx.value('message'));
    if (!messageId) throw new Error('Which message? Set the Message field (e.g. {var.sent.id}).');
    const customIds = ctx
      .str('customIds')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const ix = await collectors.waitForComponent({ messageId, customIds, userId: ctx.id('user'), timeoutMs: waitMs(ctx, ctx.duration('timeout'), 60), signal: ctx.run.signal });
    if (!ix) return 'timeout';
    const values = Array.isArray(ix.values) ? [...ix.values] : [];
    ctx.output({ customId: ix.customId, values, value: values[0] ?? '', userId: ix.user?.id ?? null, messageId });
    ctx.run.setInteraction(ix, { mode: 'update', ephemeral: false });
    return 'next';
  },

  'action.wait_for_message': async (ctx) => {
    const collectors = ctx.run.services.collectors;
    if (!collectors) throw new Error('Collectors are not available');
    const channelId = ctx.id('channel') || String((ctx.run.scope.channel as any)?.id ?? '');
    if (!channelId) throw new Error('No channel to wait in');
    const msg = await collectors.waitForMessage({
      channelId,
      userId: ctx.id('user'),
      contains: ctx.str('contains'),
      timeoutMs: waitMs(ctx, ctx.duration('timeout'), 60),
      signal: ctx.run.signal,
    });
    if (!msg) return 'timeout';
    ctx.output(serializeMessage(msg));
    if (ctx.bool('deleteReply')) await msg.delete().catch(() => undefined);
    return 'next';
  },

  'action.disable_components': async (ctx) => {
    const msg = await getMessage(ctx);
    const remove = ctx.bool('remove');
    const rows = (msg.components ?? []).map((row: any) => (typeof row.toJSON === 'function' ? row.toJSON() : row));
    const next = remove
      ? []
      : rows.map((row: any) => ({ ...row, components: (row.components ?? []).map((c: any) => ({ ...c, disabled: c.style === 5 ? c.disabled : true })) }));
    await msg.edit({ components: next.length ? next : toApiComponents([]) });
  },
};

/** Modal submission → { fieldId: value }. */
export function modalValues(ix: any): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const fields = ix?.fields?.fields;
  if (fields && typeof fields.forEach === 'function') {
    fields.forEach((f: any, id: string) => {
      out[f.customId ?? id] = f.value ?? (Array.isArray(f.values) ? [...f.values] : '');
    });
  } else if (ix?.fields && typeof ix.fields === 'object') {
    for (const [k, v] of Object.entries(ix.fields)) out[k] = (v as any)?.value ?? v;
  }
  return out;
}

