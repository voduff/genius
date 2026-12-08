/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Convert discord.js objects into plain template data (the context roots documented in ARCHITECTURE.md).
 * Defensive: works with partials and test fakes.
 */

import { ChannelType } from 'discord.js';

const iso = (d: any): string | null => {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const call = (obj: any, fn: string, ...args: unknown[]) => {
  try {
    return typeof obj?.[fn] === 'function' ? obj[fn](...args) : null;
  } catch {
    return null;
  }
};

export function channelTypeName(type: unknown): string {
  if (typeof type === 'string') return type;
  if (typeof type === 'number') return (ChannelType as any)[type] ?? String(type);
  return '';
}

export function serializeUser(u: any): Record<string, unknown> {
  if (!u) return {};
  return {
    id: u.id,
    username: u.username ?? '',
    displayName: u.globalName ?? u.displayName ?? u.username ?? '',
    globalName: u.globalName ?? null,
    tag: u.tag ?? u.username ?? '',
    mention: u.id ? `<@${u.id}>` : '',
    avatarUrl: call(u, 'displayAvatarURL', { size: 512 }) ?? u.avatarUrl ?? null,
    bannerUrl: call(u, 'bannerURL', { size: 1024 }) ?? null,
    bot: !!u.bot,
    createdAt: iso(u.createdAt),
  };
}

export function serializeMember(m: any): Record<string, unknown> {
  if (!m) return {};
  const roleCache = m.roles?.cache;
  const roles: string[] = roleCache
    ? [...roleCache.values()].filter((r: any) => r.id !== m.guild?.id).sort((a: any, b: any) => (b.position ?? 0) - (a.position ?? 0)).map((r: any) => r.id)
    : Array.isArray(m.roles)
      ? m.roles
      : [];
  const perms = m.permissions && typeof m.permissions.toArray === 'function' ? m.permissions.toArray() : Array.isArray(m.permissions) ? m.permissions : [];
  const user = m.user ?? {};
  return {
    id: m.id ?? user.id,
    username: user.username ?? '',
    nickname: m.nickname ?? '',
    displayName: m.displayName ?? m.nickname ?? user.globalName ?? user.username ?? '',
    roles,
    highestRoleId: m.roles?.highest?.id ?? null,
    joinedAt: iso(m.joinedAt),
    premiumSince: iso(m.premiumSince),
    timedOutUntil: iso(m.communicationDisabledUntil),
    permissions: perms,
    avatarUrl: call(m, 'displayAvatarURL', { size: 512 }) ?? null,
    mention: m.id ?? user.id ? `<@${m.id ?? user.id}>` : '',
    bot: !!user.bot,
    pending: !!m.pending,
  };
}

/** User data merged with member data (for slash command user options and fetch_member). */
export function serializeUserWithMember(user: any, member: any): Record<string, unknown> {
  const u = serializeUser(user ?? member?.user);
  if (!member) return u;
  const m = serializeMember(member);
  return { ...u, ...m, username: u.username, avatarUrl: m.avatarUrl ?? u.avatarUrl, member: true };
}

export function serializeGuild(g: any): Record<string, unknown> {
  if (!g) return {};
  return {
    id: g.id,
    name: g.name ?? '',
    memberCount: g.memberCount ?? 0,
    ownerId: g.ownerId ?? '',
    iconUrl: call(g, 'iconURL', { size: 512 }) ?? null,
    description: g.description ?? '',
    premiumTier: g.premiumTier ?? 0,
    boostCount: g.premiumSubscriptionCount ?? 0,
    createdAt: iso(g.createdAt),
  };
}

export function serializeChannel(c: any): Record<string, unknown> {
  if (!c) return {};
  return {
    id: c.id,
    name: c.name ?? '',
    type: channelTypeName(c.type),
    mention: c.id ? `<#${c.id}>` : '',
    topic: c.topic ?? '',
    parentId: c.parentId ?? null,
    nsfw: !!c.nsfw,
    position: c.position ?? null,
    url: c.url ?? (c.guildId && c.id ? `https://discord.com/channels/${c.guildId}/${c.id}` : null),
    guildId: c.guildId ?? c.guild?.id ?? null,
    isThread: typeof c.isThread === 'function' ? !!c.isThread() : false,
    memberCount: c.members?.size ?? null,
  };
}

export function serializeRole(r: any): Record<string, unknown> {
  if (!r) return {};
  return {
    id: r.id,
    name: r.name ?? '',
    color: r.hexColor ?? (typeof r.color === 'number' ? '#' + r.color.toString(16).padStart(6, '0') : ''),
    mention: r.id ? (r.guild?.id === r.id ? '@everyone' : `<@&${r.id}>`) : '',
    position: r.position ?? 0,
    hoist: !!r.hoist,
    mentionable: !!r.mentionable,
    managed: !!r.managed,
    memberCount: r.members?.size ?? 0,
    permissions: r.permissions && typeof r.permissions.toArray === 'function' ? r.permissions.toArray() : [],
  };
}

export function serializeAttachment(a: any): Record<string, unknown> {
  return { id: a.id, url: a.url, name: a.name, size: a.size, contentType: a.contentType ?? null, width: a.width ?? null, height: a.height ?? null };
}

export function serializeMessage(m: any): Record<string, unknown> {
  if (!m) return {};
  const attachments = m.attachments ? [...(m.attachments.values?.() ?? m.attachments)].map(serializeAttachment) : [];
  const mentions = {
    users: m.mentions?.users ? [...m.mentions.users.keys()] : [],
    roles: m.mentions?.roles ? [...m.mentions.roles.keys()] : [],
    channels: m.mentions?.channels ? [...m.mentions.channels.keys()] : [],
    everyone: !!m.mentions?.everyone,
  };
  return {
    id: m.id,
    content: m.content ?? '',
    url: m.url ?? (m.guildId && m.channelId ? `https://discord.com/channels/${m.guildId}/${m.channelId}/${m.id}` : null),
    authorId: m.author?.id ?? null,
    author: m.author ? serializeUser(m.author) : null,
    channelId: m.channelId ?? m.channel?.id ?? null,
    guildId: m.guildId ?? null,
    attachments,
    mentions,
    embeds: Array.isArray(m.embeds) ? m.embeds.map((e: any) => (typeof e?.toJSON === 'function' ? e.toJSON() : e)) : [],
    pinned: !!m.pinned,
    reference: m.reference?.messageId ?? null,
    createdAt: iso(m.createdAt),
    editedAt: iso(m.editedAt),
  };
}

export function serializeInteraction(ix: any): Record<string, unknown> {
  if (!ix) return {};
  let subcommand: string | null = null;
  let subcommandGroup: string | null = null;
  try {
    subcommand = ix.options?.getSubcommand?.(false) ?? null;
    subcommandGroup = ix.options?.getSubcommandGroup?.(false) ?? null;
  } catch {
    /* not a chat input command */
  }
  return {
    id: ix.id,
    customId: ix.customId ?? '',
    values: Array.isArray(ix.values) ? [...ix.values] : [],
    commandName: ix.commandName ?? '',
    subcommand,
    subcommandGroup,
    locale: ix.locale ?? '',
    guildLocale: ix.guildLocale ?? '',
    type: ix.type ?? null,
  };
}

export function serializeEmoji(e: any): Record<string, unknown> {
  if (!e) return {};
  return {
    id: e.id ?? '',
    name: e.name ?? '',
    animated: !!e.animated,
    text: e.id ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : (e.name ?? ''),
    url: e.imageURL?.() ?? e.url ?? null,
  };
}

/** Build the standard context roots for an event. */
export function baseScope(refs: { user?: any; member?: any; guild?: any; channel?: any; message?: any }): Record<string, unknown> {
  const scope: Record<string, unknown> = {};
  if (refs.user) scope.user = serializeUser(refs.user);
  if (refs.member) scope.member = serializeMember(refs.member);
  if (refs.guild) scope.guild = serializeGuild(refs.guild);
  if (refs.channel) scope.channel = serializeChannel(refs.channel);
  if (refs.message) scope.message = serializeMessage(refs.message);
  return scope;
}
