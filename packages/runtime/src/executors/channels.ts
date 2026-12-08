/* eslint-disable @typescript-eslint/no-explicit-any */
import { ChannelType } from 'discord.js';
import { getChannel, getGuild, getMessage, reason, resolveRole } from '../engine/discord';
import { serializeChannel } from '../engine/serialize';
import type { ExecContext, Executor } from '../engine/types';
import { isSnowflake, toId } from '../engine/values';

const TYPE: Record<string, number> = {
  GuildText: ChannelType.GuildText,
  GuildVoice: ChannelType.GuildVoice,
  GuildCategory: ChannelType.GuildCategory,
  GuildAnnouncement: ChannelType.GuildAnnouncement,
  GuildStageVoice: ChannelType.GuildStageVoice,
  GuildForum: ChannelType.GuildForum,
};

const perms = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);

/** Resolve a role-or-member overwrite target; returns its id. */
async function overwriteTarget(ctx: ExecContext, value: unknown, type: string, guild: any): Promise<string> {
  const id = toId(value);
  if (!id) throw new Error('Permission target (role or user) is required');
  if (isSnowflake(id)) return id;
  if (type === 'role') return (await resolveRole(ctx, id, guild)).id;
  throw new Error(`"${id}" is not a valid user ID`);
}

function overwriteMap(allow: string[], deny: string[], reset: string[] = []): Record<string, boolean | null> {
  const out: Record<string, boolean | null> = {};
  for (const p of allow) out[p] = true;
  for (const p of deny) out[p] = false;
  for (const p of reset) out[p] = null;
  return out;
}

async function getThread(ctx: ExecContext): Promise<any> {
  const ch = await getChannel(ctx, 'thread');
  if (typeof ch.isThread === 'function' && !ch.isThread()) throw new Error(`#${ch.name ?? ch.id} is not a thread`);
  return ch;
}

const LOCK_PERMS = ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'CreatePrivateThreads', 'AddReactions'];

export const CHANNEL_EXECUTORS: Record<string, Executor> = {
  'action.create_channel': async (ctx) => {
    const guild = await getGuild(ctx);
    const name = ctx.str('name').trim();
    if (!name) throw new Error('Channel name is required');
    const typeName = ctx.str('type') || 'GuildText';
    const type = TYPE[typeName] ?? ChannelType.GuildText;
    const opts: Record<string, any> = { name: name.slice(0, 100), type, reason: reason(ctx) };
    const isText = type === ChannelType.GuildText || type === ChannelType.GuildAnnouncement || type === ChannelType.GuildForum;
    const isVoice = type === ChannelType.GuildVoice || type === ChannelType.GuildStageVoice;
    const parentId = type === ChannelType.GuildCategory ? '' : ctx.id('parent');
    if (parentId) opts.parent = parentId;
    if (isText) {
      const topic = ctx.str('topic').trim();
      if (topic) opts.topic = topic.slice(0, 1024);
      opts.nsfw = ctx.bool('nsfw');
      const slow = ctx.int('slowmode', 0);
      if (slow > 0) opts.rateLimitPerUser = Math.min(21600, slow);
    }
    if (type === ChannelType.GuildVoice) {
      const limit = ctx.int('userLimit', 0);
      if (limit > 0) opts.userLimit = Math.min(99, limit);
    }
    if (isVoice) {
      const kbps = ctx.int('bitrate', 64);
      if (kbps > 0) opts.bitrate = Math.max(8, Math.min(384, kbps)) * 1000;
    }
    const pos = ctx.optNum('position');
    if (pos !== undefined) opts.position = pos;
    const overwrites: any[] = [];
    if (parentId && ctx.bool('syncPermissions')) {
      const parent = guild.channels.cache.get(parentId) ?? (await guild.channels.fetch(parentId).catch(() => null));
      for (const ow of parent?.permissionOverwrites?.cache?.values() ?? []) overwrites.push({ id: ow.id, type: ow.type, allow: ow.allow, deny: ow.deny });
    }
    for (const ow of ctx.list<Record<string, unknown>>('overwrites')) {
      if (!ow) continue;
      const t = ow.targetType === 'member' ? 'member' : 'role';
      const id = await overwriteTarget(ctx, ow.target, t, guild);
      overwrites.push({ id, type: t === 'member' ? 1 : 0, allow: perms(ow.allow), deny: perms(ow.deny) });
    }
    if (overwrites.length) opts.permissionOverwrites = overwrites;
    const ch = await guild.channels.create(opts);
    ctx.output(serializeChannel(ch));
  },

  'action.edit_channel': async (ctx) => {
    const ch = await getChannel(ctx, 'channel');
    const data: Record<string, any> = {};
    const name = ctx.str('name').trim();
    if (name) data.name = name.slice(0, 100);
    const topic = ctx.str('topic').trim();
    if (topic) data.topic = topic.slice(0, 1024);
    const parent = ctx.id('parent');
    if (parent) data.parent = parent;
    const nsfw = ctx.str('nsfw');
    if (nsfw === 'true' || nsfw === 'false') data.nsfw = nsfw === 'true';
    const pos = ctx.optNum('position');
    if (pos !== undefined) data.position = pos;
    const limit = ctx.optNum('userLimit');
    if (limit !== undefined) data.userLimit = Math.max(0, Math.min(99, limit));
    const kbps = ctx.optNum('bitrate');
    if (kbps !== undefined) data.bitrate = Math.max(8, Math.min(384, kbps)) * 1000;
    if (!Object.keys(data).length) return;
    await ch.edit({ ...data, reason: reason(ctx) });
  },

  'action.delete_channel': async (ctx) => {
    const ch = await getChannel(ctx, 'channel', { fallbackCurrent: false });
    await ch.delete(reason(ctx));
  },

  'action.clone_channel': async (ctx) => {
    const ch = await getChannel(ctx, 'channel');
    const name = ctx.str('name').trim();
    const clone = await ch.clone({ ...(name ? { name } : {}), reason: reason(ctx) });
    ctx.output(serializeChannel(clone));
  },

  'action.set_channel_permissions': async (ctx) => {
    const ch = await getChannel(ctx, 'channel');
    const guild = ch.guild ?? (await getGuild(ctx));
    const t = ctx.str('targetType') === 'role' ? 'role' : 'member';
    const id = await overwriteTarget(ctx, ctx.value('target'), t, guild);
    const mode = ctx.str('mode') || 'merge';
    const r = reason(ctx);
    if (mode === 'remove') {
      await ch.permissionOverwrites.delete(id, r);
      return;
    }
    const map = overwriteMap(perms(ctx.value('allow')), perms(ctx.value('deny')), mode === 'merge' ? perms(ctx.value('reset')) : []);
    const opts = { reason: r, type: t === 'member' ? 1 : 0 };
    if (mode === 'replace') await ch.permissionOverwrites.create(id, map, opts);
    else await ch.permissionOverwrites.edit(id, map, opts);
  },

  'action.lock_channel': async (ctx) => {
    const ch = await getChannel(ctx, 'channel');
    const guild = ch.guild ?? (await getGuild(ctx));
    const roleId = toId(ctx.value('role')) || guild.id;
    const role = roleId === guild.id ? guild.roles.everyone : await resolveRole(ctx, roleId, guild);
    await ch.permissionOverwrites.edit(role.id ?? roleId, overwriteMap([], LOCK_PERMS), { reason: reason(ctx), type: 0 });
  },

  'action.unlock_channel': async (ctx) => {
    const ch = await getChannel(ctx, 'channel');
    const guild = ch.guild ?? (await getGuild(ctx));
    const roleId = toId(ctx.value('role')) || guild.id;
    const role = roleId === guild.id ? guild.roles.everyone : await resolveRole(ctx, roleId, guild);
    await ch.permissionOverwrites.edit(role.id ?? roleId, overwriteMap([], [], LOCK_PERMS), { reason: reason(ctx), type: 0 });
  },

  'action.set_slowmode': async (ctx) => {
    const ch = await getChannel(ctx, 'channel');
    const seconds = Math.round(ctx.duration('seconds') ?? 0);
    if (seconds > 21600) throw new Error('Slowmode can be at most 6 hours');
    await ch.setRateLimitPerUser(seconds, reason(ctx));
  },

  'action.fetch_channel': async (ctx) => {
    const ch = await getChannel(ctx, 'channel');
    ctx.output(serializeChannel(ch));
  },

  'action.list_channels': async (ctx) => {
    const guild = await getGuild(ctx);
    const all = await guild.channels.fetch();
    const types = (Array.isArray(ctx.value('types')) ? (ctx.value('types') as string[]) : []).map((t) => TYPE[t]).filter((t) => t !== undefined);
    const parent = ctx.id('parent');
    const list = [...all.values()]
      .filter(Boolean)
      .filter((c: any) => (!types.length || types.includes(c.type)) && (!parent || c.parentId === parent))
      .sort((a: any, b: any) => (a.rawPosition ?? a.position ?? 0) - (b.rawPosition ?? b.position ?? 0));
    ctx.output(list.map(serializeChannel));
  },

  /* ───────── threads ───────── */

  'action.create_thread': async (ctx) => {
    const mode = ctx.str('mode') || 'message';
    const name = ctx.str('name').trim().slice(0, 100);
    if (!name) throw new Error('Thread name is required');
    const autoArchiveDuration = Number(ctx.str('autoArchive') || 1440);
    const slow = ctx.int('slowmode', 0);
    const base: Record<string, any> = { name, autoArchiveDuration, reason: reason(ctx) };
    if (slow > 0) base.rateLimitPerUser = Math.min(21600, slow);
    let thread: any;
    if (mode === 'message') {
      const msg = await getMessage(ctx);
      thread = await msg.startThread(base);
    } else {
      const ch = await getChannel(ctx, 'channel');
      if (mode === 'forum') {
        if (ch.type !== ChannelType.GuildForum && ch.type !== ChannelType.GuildMedia) throw new Error(`#${ch.name} is not a forum channel`);
        const content = ctx.str('content').trim();
        if (!content) throw new Error('Forum posts need a first message');
        const tagNames = ctx
          .str('tags')
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        const appliedTags = (ch.availableTags ?? []).filter((t: any) => tagNames.includes(t.name.toLowerCase()) || tagNames.includes(t.id)).map((t: any) => t.id);
        thread = await ch.threads.create({ ...base, message: { content: content.slice(0, 2000) }, ...(appliedTags.length ? { appliedTags } : {}) });
      } else {
        const priv = ctx.bool('private');
        thread = await ch.threads.create({ ...base, type: priv ? ChannelType.PrivateThread : ChannelType.PublicThread });
      }
    }
    ctx.output(serializeChannel(thread));
  },

  'action.archive_thread': async (ctx) => {
    const t = await getThread(ctx);
    await t.setArchived(ctx.bool('archived'), reason(ctx));
  },

  'action.lock_thread': async (ctx) => {
    const t = await getThread(ctx);
    await t.setLocked(ctx.bool('locked'), reason(ctx));
  },

  'action.add_thread_member': async (ctx) => {
    const t = await getThread(ctx);
    const id = ctx.id('user') || String((ctx.run.scope.user as any)?.id ?? '');
    await t.members.add(id);
  },

  'action.remove_thread_member': async (ctx) => {
    const t = await getThread(ctx);
    const id = ctx.id('user') || String((ctx.run.scope.user as any)?.id ?? '');
    await t.members.remove(id);
  },
};

