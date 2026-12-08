/* eslint-disable @typescript-eslint/no-explicit-any */
import { ActivityType, AuditLogEvent, WebhookClient } from 'discord.js';
import { parseDate } from '../engine/dates';
import { getChannel, getGuild, reason, requireClient } from '../engine/discord';
import { buildPayload } from '../engine/payload';
import { serializeEmoji, serializeGuild } from '../engine/serialize';
import type { ExecContext, Executor } from '../engine/types';
import { stringify, toId } from '../engine/values';
import { downloadBuffer } from '../services/http';
import { sentInfo } from './util';

async function image(ctx: ExecContext, key: string, maxBytes: number): Promise<Buffer | undefined> {
  const url = ctx.str(key).trim();
  if (!url) return undefined;
  const dl = await downloadBuffer(url, { allowPrivate: ctx.run.services.allowPrivateHttp, maxBytes, signal: ctx.run.signal });
  return dl.data;
}

function date(ctx: ExecContext, key: string, required: boolean): Date | undefined {
  const v = ctx.value(key);
  if (v === undefined || v === null || stringify(v).trim() === '') {
    if (required) throw new Error(`${key === 'startAt' ? 'Start' : 'End'} time is required`);
    return undefined;
  }
  const d = parseDate(v);
  if (!d) throw new Error(`Invalid date "${stringify(v)}"`);
  return d;
}

function inviteCode(v: string): string {
  const m = v.trim().match(/(?:discord\.gg|discord(?:app)?\.com\/invite)\/([\w-]+)/i);
  return m ? m[1] : v.trim();
}

const STATUS: Record<string, number> = { Active: 2, Completed: 3, Canceled: 4 };

export const SERVER_EXECUTORS: Record<string, Executor> = {
  'action.fetch_guild': async (ctx) => {
    const guild = await getGuild(ctx);
    const full = typeof guild.fetch === 'function' ? await guild.fetch().catch(() => guild) : guild;
    ctx.output({
      ...serializeGuild(full),
      channelCount: full.channels?.cache?.size ?? 0,
      roleCount: full.roles?.cache?.size ?? 0,
      emojiCount: full.emojis?.cache?.size ?? 0,
      verificationLevel: full.verificationLevel ?? null,
      vanityCode: full.vanityURLCode ?? null,
      bannerUrl: full.bannerURL?.() ?? null,
    });
  },

  'action.edit_guild': async (ctx) => {
    const guild = await getGuild(ctx);
    const data: Record<string, unknown> = {};
    const name = ctx.str('name').trim();
    if (name) data.name = name.slice(0, 100);
    const icon = await image(ctx, 'iconUrl', 10 * 1024 * 1024);
    if (icon) data.icon = icon;
    const desc = ctx.str('description').trim();
    if (desc) data.description = desc;
    const sys = ctx.id('systemChannel');
    if (sys) data.systemChannel = sys;
    if (!Object.keys(data).length) return;
    await guild.edit({ ...data, reason: reason(ctx) });
  },

  'action.fetch_audit_log': async (ctx) => {
    const guild = await getGuild(ctx);
    const action = ctx.str('action');
    const opts: Record<string, unknown> = { limit: Math.max(1, Math.min(100, ctx.int('limit', 10))) };
    if (action && action !== 'any') {
      const type = (AuditLogEvent as any)[action];
      if (type === undefined) throw new Error(`Unknown audit log action "${action}"`);
      opts.type = type;
    }
    const user = ctx.id('user');
    if (user) opts.user = user;
    const logs = await guild.fetchAuditLogs(opts);
    ctx.output(
      [...logs.entries.values()].map((e: any) => ({
        id: e.id,
        action: (AuditLogEvent as any)[e.action] ?? e.action,
        executorId: e.executorId ?? e.executor?.id ?? null,
        targetId: e.targetId ?? e.target?.id ?? null,
        reason: e.reason ?? '',
        createdAt: e.createdAt?.toISOString?.() ?? null,
        changes: e.changes ?? [],
      })),
    );
  },

  'action.leave_guild': async (ctx) => {
    const guild = await getGuild(ctx);
    await guild.leave();
  },

  'action.list_guilds': async (ctx) => {
    const client = requireClient(ctx);
    ctx.output([...client.guilds.cache.values()].map((g: any) => ({ id: g.id, name: g.name, memberCount: g.memberCount, iconUrl: g.iconURL?.() ?? null })));
  },

  /* ───────── webhooks ───────── */

  'action.create_webhook': async (ctx) => {
    const ch = await getChannel(ctx, 'channel');
    if (typeof ch.createWebhook !== 'function') throw new Error('Webhooks can only be created in text channels');
    const avatar = await image(ctx, 'avatarUrl', 8 * 1024 * 1024);
    const wh = await ch.createWebhook({ name: ctx.str('name').trim().slice(0, 80) || 'Genius', ...(avatar ? { avatar } : {}), reason: reason(ctx) });
    ctx.output({ id: wh.id, name: wh.name, url: wh.url, channelId: wh.channelId, token: wh.token ?? null });
  },

  'action.send_webhook': async (ctx) => {
    const url = ctx.str('url').trim();
    if (!/^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+/.test(url)) throw new Error('Not a Discord webhook URL');
    const client = new WebhookClient({ url });
    try {
      const payload = await buildPayload(ctx);
      const username = ctx.str('username').trim();
      const avatarURL = ctx.str('avatarUrl').trim();
      const threadId = ctx.id('threadId');
      const msg = await client.send({ ...payload, ...(username ? { username: username.slice(0, 80) } : {}), ...(avatarURL ? { avatarURL } : {}), ...(threadId ? { threadId } : {}) } as any);
      ctx.output(sentInfo(msg));
    } finally {
      client.destroy();
    }
  },

  'action.delete_webhook': async (ctx) => {
    const v = ctx.str('webhook').trim();
    if (!v) throw new Error('Webhook URL or ID is required');
    if (/^https?:\/\//.test(v)) {
      const client = new WebhookClient({ url: v });
      try {
        await client.delete(reason(ctx));
      } finally {
        client.destroy();
      }
      return;
    }
    const client = requireClient(ctx);
    await client.deleteWebhook(toId(v), { reason: reason(ctx) });
  },

  'action.list_webhooks': async (ctx) => {
    const chId = ctx.id('channel');
    let hooks: any;
    if (chId) {
      const ch = await getChannel(ctx, 'channel');
      hooks = await ch.fetchWebhooks();
    } else {
      const guild = await getGuild(ctx);
      hooks = await guild.fetchWebhooks();
    }
    ctx.output([...hooks.values()].map((w: any) => ({ id: w.id, name: w.name, channelId: w.channelId, url: w.token ? w.url : null })));
  },

  /* ───────── emojis & stickers ───────── */

  'action.create_emoji': async (ctx) => {
    const guild = await getGuild(ctx);
    const name = ctx.str('name').trim();
    if (!/^\w{2,32}$/.test(name)) throw new Error('Emoji names must be 2–32 letters, numbers or underscores');
    const attachment = await image(ctx, 'imageUrl', 256 * 1024);
    if (!attachment) throw new Error('Image URL is required');
    const roles = ctx
      .list<Record<string, unknown>>('roles')
      .map((r) => toId(r?.role))
      .filter(Boolean);
    const emoji = await guild.emojis.create({ attachment, name, ...(roles.length ? { roles } : {}), reason: reason(ctx) });
    ctx.output(serializeEmoji(emoji));
  },

  'action.delete_emoji': async (ctx) => {
    const guild = await getGuild(ctx);
    const v = ctx.str('emoji').trim();
    const id = toId(v);
    const emojis = await guild.emojis.fetch();
    const emoji = emojis.get(id) ?? emojis.find((e: any) => e.name === v.replace(/:/g, ''));
    if (!emoji) throw new Error(`Emoji "${v}" not found`);
    await emoji.delete(reason(ctx));
  },

  'action.list_emojis': async (ctx) => {
    const guild = await getGuild(ctx);
    const emojis = await guild.emojis.fetch();
    ctx.output([...emojis.values()].map(serializeEmoji));
  },

  'action.create_sticker': async (ctx) => {
    const guild = await getGuild(ctx);
    const file = await image(ctx, 'imageUrl', 512 * 1024);
    if (!file) throw new Error('Image URL is required');
    const sticker = await guild.stickers.create({
      file,
      name: ctx.str('name').trim().slice(0, 30),
      tags: ctx.str('tags').trim() || '⭐',
      description: ctx.str('description').trim(),
      reason: reason(ctx),
    });
    ctx.output({ id: sticker.id, name: sticker.name, url: sticker.url ?? null });
  },

  'action.delete_sticker': async (ctx) => {
    const guild = await getGuild(ctx);
    const v = ctx.str('sticker').trim();
    const stickers = await guild.stickers.fetch();
    const sticker = stickers.get(toId(v)) ?? stickers.find((s: any) => s.name.toLowerCase() === v.toLowerCase());
    if (!sticker) throw new Error(`Sticker "${v}" not found`);
    await sticker.delete(reason(ctx));
  },

  /* ───────── scheduled events ───────── */

  'action.create_scheduled_event': async (ctx) => {
    const guild = await getGuild(ctx);
    const kind = ctx.str('entityType') || 'voice';
    const entityType = kind === 'stage' ? 1 : kind === 'external' ? 3 : 2;
    const start = date(ctx, 'startAt', true)!;
    const end = date(ctx, 'endAt', entityType === 3);
    if (start.getTime() < Date.now()) throw new Error('Start time must be in the future');
    const opts: Record<string, unknown> = {
      name: ctx.str('name').trim().slice(0, 100),
      description: ctx.str('description').trim().slice(0, 1000) || undefined,
      scheduledStartTime: start,
      ...(end ? { scheduledEndTime: end } : {}),
      privacyLevel: 2,
      entityType,
      reason: reason(ctx),
    };
    if (entityType === 3) {
      const location = ctx.str('location').trim();
      if (!location) throw new Error('Location is required for external events');
      opts.entityMetadata = { location: location.slice(0, 100) };
    } else {
      const ch = ctx.id('channel');
      if (!ch) throw new Error('Channel is required');
      opts.channel = ch;
    }
    const img = await image(ctx, 'imageUrl', 10 * 1024 * 1024);
    if (img) opts.image = img;
    const ev = await guild.scheduledEvents.create(opts);
    ctx.output({ id: ev.id, name: ev.name, url: ev.url ?? null, startAt: ev.scheduledStartAt?.toISOString?.() ?? start.toISOString() });
  },

  'action.edit_scheduled_event': async (ctx) => {
    const guild = await getGuild(ctx);
    const id = toId(ctx.str('event'));
    const data: Record<string, unknown> = {};
    const name = ctx.str('name').trim();
    if (name) data.name = name.slice(0, 100);
    const desc = ctx.str('description').trim();
    if (desc) data.description = desc.slice(0, 1000);
    const start = date(ctx, 'startAt', false);
    if (start) data.scheduledStartTime = start;
    const end = date(ctx, 'endAt', false);
    if (end) data.scheduledEndTime = end;
    const status = ctx.str('status');
    if (STATUS[status]) data.status = STATUS[status];
    if (!Object.keys(data).length) return;
    await guild.scheduledEvents.edit(id, { ...data, reason: reason(ctx) });
  },

  'action.delete_scheduled_event': async (ctx) => {
    const guild = await getGuild(ctx);
    await guild.scheduledEvents.delete(toId(ctx.str('event')));
  },

  'action.list_scheduled_events': async (ctx) => {
    const guild = await getGuild(ctx);
    const events = await guild.scheduledEvents.fetch({ withUserCount: true });
    ctx.output(
      [...events.values()].map((e: any) => ({
        id: e.id,
        name: e.name,
        description: e.description ?? '',
        startAt: e.scheduledStartAt?.toISOString?.() ?? null,
        endAt: e.scheduledEndAt?.toISOString?.() ?? null,
        status: e.status,
        userCount: e.userCount ?? null,
        url: e.url ?? null,
        channelId: e.channelId ?? null,
        location: e.entityMetadata?.location ?? null,
      })),
    );
  },

  /* ───────── invites ───────── */

  'action.create_invite': async (ctx) => {
    const ch = await getChannel(ctx, 'channel');
    const maxAge = Math.min(604800, Math.round(ctx.duration('maxAge') ?? 86400));
    const invite = await ch.createInvite({
      maxAge,
      maxUses: Math.max(0, Math.min(100, ctx.int('maxUses', 0))),
      temporary: ctx.bool('temporary'),
      unique: ctx.bool('unique'),
      reason: reason(ctx),
    });
    ctx.output({ code: invite.code, url: invite.url, maxAge: invite.maxAge, maxUses: invite.maxUses, expiresAt: invite.expiresAt?.toISOString?.() ?? null });
  },

  'action.delete_invite': async (ctx) => {
    const code = inviteCode(ctx.str('invite'));
    if (!code) throw new Error('Invite code is required');
    const client = requireClient(ctx);
    const invite = await client.fetchInvite(code);
    await invite.delete(reason(ctx));
  },

  'action.list_invites': async (ctx) => {
    const chId = ctx.id('channel');
    let invites: any;
    if (chId) {
      const ch = await getChannel(ctx, 'channel');
      invites = await ch.fetchInvites();
    } else {
      const guild = await getGuild(ctx);
      invites = await guild.invites.fetch();
    }
    ctx.output(
      [...invites.values()].map((i: any) => ({
        code: i.code,
        url: i.url,
        uses: i.uses ?? 0,
        maxUses: i.maxUses ?? 0,
        inviterId: i.inviterId ?? i.inviter?.id ?? null,
        channelId: i.channelId ?? i.channel?.id ?? null,
        expiresAt: i.expiresAt?.toISOString?.() ?? null,
      })),
    );
  },

  /* ───────── bot ───────── */

  'action.set_presence': async (ctx) => {
    const client = requireClient(ctx);
    const status = ctx.str('status') || 'online';
    const rawType = ctx.raw('activities');
    const type = String(Array.isArray(rawType) ? (rawType[0] ?? 'none') : (rawType ?? 'Playing'));
    const text = ctx.str('text').trim();
    const activities: any[] = [];
    if (type !== 'none' && text) {
      const t = (ActivityType as any)[type] ?? ActivityType.Playing;
      if (t === ActivityType.Custom) activities.push({ name: 'Custom Status', state: text.slice(0, 128), type: t });
      else activities.push({ name: text.slice(0, 128), type: t, ...(t === ActivityType.Streaming && ctx.str('streamUrl').trim() ? { url: ctx.str('streamUrl').trim() } : {}) });
    }
    client.user.setPresence({ status, activities });
  },

  'action.set_bot_nickname': async (ctx) => {
    const guild = await getGuild(ctx);
    const me = guild.members.me ?? (await guild.members.fetchMe());
    const nick = ctx.str('nickname').trim();
    await me.setNickname(nick ? nick.slice(0, 32) : null);
  },

  'action.log': (ctx) => {
    const level = (['debug', 'info', 'warn', 'error'] as const).find((l) => l === ctx.str('level')) ?? 'info';
    ctx.run.log(level, ctx.str('message'), ctx.node.id);
  },
};
