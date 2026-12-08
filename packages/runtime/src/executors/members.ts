/* eslint-disable @typescript-eslint/no-explicit-any */
import { getChannel, getGuild, getMember, getRole, getUser, reason, resolveRole } from '../engine/discord';
import { serializeChannel, serializeRole, serializeUser, serializeUserWithMember } from '../engine/serialize';
import type { Executor } from '../engine/types';
import { toId } from '../engine/values';

const MAX_TIMEOUT_S = 28 * 24 * 3600;

function parsePermissions(v: unknown): string[] {
  return Array.isArray(v) ? v.map(String).filter(Boolean) : [];
}

export const MEMBER_EXECUTORS: Record<string, Executor> = {
  'action.fetch_member': async (ctx) => {
    const member = await getMember(ctx, 'user');
    ctx.output(serializeUserWithMember(member.user, member));
  },

  'action.fetch_user': async (ctx) => {
    const user = await getUser(ctx, 'user');
    const full = typeof user.fetch === 'function' ? await user.fetch(true).catch(() => user) : user;
    ctx.output(serializeUser(full));
  },

  'action.set_nickname': async (ctx) => {
    const member = await getMember(ctx, 'user');
    const nick = ctx.str('nickname').trim();
    if (nick.length > 32) throw new Error('Nicknames can be at most 32 characters');
    await member.setNickname(nick || null, reason(ctx));
  },

  'action.list_members': async (ctx) => {
    const guild = await getGuild(ctx);
    const limit = Math.max(1, Math.min(1000, ctx.int('limit', 100)));
    const roleId = ctx.id('role');
    const humansOnly = ctx.bool('humansOnly');
    const all = await guild.members.fetch({ limit: 1000 }).catch(() => guild.members.cache);
    let members = [...all.values()];
    if (roleId) {
      const role = await resolveRole(ctx, roleId, guild);
      members = members.filter((m: any) => m.roles.cache.has(role.id));
    }
    if (humansOnly) members = members.filter((m: any) => !m.user?.bot);
    ctx.output(members.slice(0, limit).map((m: any) => serializeUserWithMember(m.user, m)));
  },

  'action.search_members': async (ctx) => {
    const guild = await getGuild(ctx);
    const query = ctx.str('query').trim();
    if (!query) throw new Error('Query is required');
    const res = await guild.members.search({ query, limit: Math.max(1, Math.min(100, ctx.int('limit', 10))) });
    ctx.output([...res.values()].map((m: any) => serializeUserWithMember(m.user, m)));
  },

  /* ───────── moderation ───────── */

  'action.kick_member': async (ctx) => {
    const member = await getMember(ctx, 'user');
    if (!member.kickable && member.kickable !== undefined) throw new Error(`Cannot kick ${member.user?.username ?? member.id}: their highest role is above the bot's (or they own the server).`);
    await member.kick(reason(ctx));
  },

  'action.ban_member': async (ctx) => {
    const guild = await getGuild(ctx);
    const userId = ctx.id('user');
    if (!userId) throw new Error('User is required');
    const days = Math.max(0, Math.min(7, Number(ctx.str('deleteMessageDays') || 0)));
    await guild.members.ban(userId, { reason: reason(ctx), deleteMessageSeconds: days * 86400 });
  },

  'action.unban_member': async (ctx) => {
    const guild = await getGuild(ctx);
    const userId = ctx.id('user');
    if (!userId) throw new Error('User is required');
    await guild.members.unban(userId, reason(ctx));
  },

  'action.timeout_member': async (ctx) => {
    const member = await getMember(ctx, 'user');
    const seconds = ctx.duration('duration') ?? 600;
    if (seconds <= 0) {
      await member.timeout(null, reason(ctx));
      return;
    }
    if (seconds > MAX_TIMEOUT_S) throw new Error('Timeouts can last at most 28 days');
    if (member.moderatable === false) throw new Error(`Cannot timeout ${member.user?.username ?? member.id}: missing permission or their role is above the bot's.`);
    await member.timeout(Math.round(seconds * 1000), reason(ctx));
  },

  'action.remove_timeout': async (ctx) => {
    const member = await getMember(ctx, 'user');
    await member.timeout(null, reason(ctx));
  },

  'action.fetch_bans': async (ctx) => {
    const guild = await getGuild(ctx);
    const limit = Math.max(1, Math.min(1000, ctx.int('limit', 100)));
    const bans = await guild.bans.fetch({ limit });
    ctx.output([...bans.values()].map((b: any) => ({ user: serializeUser(b.user), userId: b.user?.id, reason: b.reason ?? '' })));
  },

  'action.automod_keyword_rule': async (ctx) => {
    const guild = await getGuild(ctx);
    const split = (s: string) =>
      s
        .split(/[\n,]/)
        .map((x) => x.trim())
        .filter(Boolean);
    const keywords = split(ctx.str('keywords'));
    if (!keywords.length) throw new Error('At least one keyword is required');
    const actions: any[] = [];
    if (ctx.bool('blockMessage')) {
      const msg = ctx.str('customMessage').trim();
      actions.push({ type: 1, metadata: msg ? { customMessage: msg.slice(0, 150) } : {} });
    }
    const alert = ctx.id('alertChannel');
    if (alert) actions.push({ type: 2, metadata: { channel: alert } });
    const timeout = ctx.duration('timeoutDuration');
    if (timeout && timeout > 0) actions.push({ type: 3, metadata: { durationSeconds: Math.min(timeout, 2419200) } });
    if (!actions.length) throw new Error('Choose at least one action (block, alert or timeout)');
    const exemptRoles = ctx
      .list<Record<string, unknown>>('exemptRoles')
      .map((r) => toId(r?.role))
      .filter(Boolean);
    const rule = await guild.autoModerationRules.create({
      name: ctx.str('name').trim() || 'Blocked words',
      eventType: 1,
      triggerType: 1,
      triggerMetadata: { keywordFilter: keywords.slice(0, 1000), allowList: split(ctx.str('allowList')).slice(0, 100) },
      actions,
      enabled: true,
      exemptRoles,
      reason: reason(ctx),
    });
    ctx.output({ id: rule.id, name: rule.name });
  },

  /* ───────── voice ───────── */

  'action.move_member': async (ctx) => {
    const member = await getMember(ctx, 'user');
    if (!member.voice?.channelId) throw new Error('The member is not in a voice channel');
    const channel = await getChannel(ctx, 'channel', { fallbackCurrent: false });
    await member.voice.setChannel(channel, reason(ctx));
  },

  'action.disconnect_member': async (ctx) => {
    const member = await getMember(ctx, 'user');
    if (!member.voice?.channelId) return;
    await member.voice.disconnect(reason(ctx));
  },

  'action.voice_mute': async (ctx) => {
    const member = await getMember(ctx, 'user');
    if (!member.voice?.channelId) throw new Error('The member is not in a voice channel');
    await member.voice.setMute(ctx.bool('mute'), reason(ctx));
  },

  'action.voice_deafen': async (ctx) => {
    const member = await getMember(ctx, 'user');
    if (!member.voice?.channelId) throw new Error('The member is not in a voice channel');
    await member.voice.setDeaf(ctx.bool('deafen'), reason(ctx));
  },

  'action.fetch_voice_state': async (ctx) => {
    const member = await getMember(ctx, 'user');
    const v = member.voice;
    if (!v?.channelId) {
      ctx.output({ channelId: null, channel: null, muted: false, deafened: false, streaming: false });
      return 'not_in_voice';
    }
    ctx.output({
      channelId: v.channelId,
      channel: serializeChannel(v.channel),
      muted: !!(v.mute || v.selfMute),
      deafened: !!(v.deaf || v.selfDeaf),
      serverMuted: !!v.serverMute,
      serverDeafened: !!v.serverDeaf,
      streaming: !!v.streaming,
      video: !!v.selfVideo,
    });
    return 'next';
  },

  /* ───────── roles ───────── */

  'action.add_role': async (ctx) => {
    const guild = await getGuild(ctx);
    const member = await getMember(ctx, 'user', guild);
    const role = await getRole(ctx, 'role', guild);
    await member.roles.add(role, reason(ctx));
  },

  'action.remove_role': async (ctx) => {
    const guild = await getGuild(ctx);
    const member = await getMember(ctx, 'user', guild);
    const role = await getRole(ctx, 'role', guild);
    await member.roles.remove(role, reason(ctx));
  },

  'action.toggle_role': async (ctx) => {
    const guild = await getGuild(ctx);
    const member = await getMember(ctx, 'user', guild);
    const role = await getRole(ctx, 'role', guild);
    if (member.roles.cache.has(role.id)) {
      await member.roles.remove(role, reason(ctx));
      return 'removed';
    }
    await member.roles.add(role, reason(ctx));
    return 'added';
  },

  'action.create_role': async (ctx) => {
    const guild = await getGuild(ctx);
    const name = ctx.str('name').trim();
    if (!name) throw new Error('Role name is required');
    const opts: Record<string, unknown> = { name: name.slice(0, 100), hoist: ctx.bool('hoist'), mentionable: ctx.bool('mentionable'), reason: reason(ctx) };
    const color = ctx.str('color').trim();
    if (color) opts.color = color.startsWith('#') ? color : `#${color}`;
    const perms = parsePermissions(ctx.value('permissions'));
    if (perms.length) opts.permissions = perms;
    const icon = ctx.str('icon').trim();
    if (icon) opts.unicodeEmoji = icon;
    const role = await guild.roles.create(opts);
    ctx.output(serializeRole(role));
  },

  'action.edit_role': async (ctx) => {
    const guild = await getGuild(ctx);
    const role = await getRole(ctx, 'role', guild);
    const data: Record<string, unknown> = {};
    const name = ctx.str('name').trim();
    if (name) data.name = name.slice(0, 100);
    const color = ctx.str('color').trim();
    if (color) data.color = color.startsWith('#') ? color : `#${color}`;
    for (const k of ['hoist', 'mentionable']) {
      const v = ctx.str(k);
      if (v === 'true' || v === 'false') data[k] = v === 'true';
    }
    const perms = parsePermissions(ctx.value('permissions'));
    if (perms.length) data.permissions = perms;
    const pos = ctx.optNum('position');
    if (pos !== undefined) data.position = pos;
    if (!Object.keys(data).length) return;
    await role.edit({ ...data, reason: reason(ctx) });
  },

  'action.delete_role': async (ctx) => {
    const guild = await getGuild(ctx);
    const role = await getRole(ctx, 'role', guild);
    await role.delete(reason(ctx));
  },

  'action.fetch_role': async (ctx) => {
    const role = await getRole(ctx, 'role');
    ctx.output(serializeRole(role));
  },

  'action.list_member_roles': async (ctx) => {
    const member = await getMember(ctx, 'user');
    const roles = [...member.roles.cache.values()].filter((r: any) => r.id !== member.guild?.id).sort((a: any, b: any) => b.position - a.position);
    ctx.output(roles.map(serializeRole));
  },

  'action.list_roles': async (ctx) => {
    const guild = await getGuild(ctx);
    const roles = await guild.roles.fetch();
    ctx.output([...roles.values()].sort((a: any, b: any) => b.position - a.position).map(serializeRole));
  },
};

