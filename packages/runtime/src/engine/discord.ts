/* eslint-disable @typescript-eslint/no-explicit-any */
/** Helpers for executors to resolve Discord objects from field values + run context. */
import type { ExecContext } from './types';
import { isSnowflake, toId } from './values';

export function requireClient(ctx: ExecContext): any {
  const c = ctx.run.services.client;
  if (!c) throw new Error('Discord client is not available');
  return c;
}

/** Guild from field `key` (empty → current guild). */
export async function getGuild(ctx: ExecContext, key = 'guild'): Promise<any> {
  const fieldExists = ctx.def.fields.some((f) => f.key === key);
  let id = fieldExists ? ctx.id(key) : '';
  const current = ctx.run.discord.guild;
  if (!id) {
    if (current) return current;
    id = toId((ctx.run.scope.guild as any)?.id);
  }
  if (!id) throw new Error('This block needs a server, but the flow is not running in one (set the Server field).');
  if (current?.id === id) return current;
  const client = requireClient(ctx);
  const cached = client.guilds?.cache?.get(id);
  if (cached) return cached;
  try {
    return await client.guilds.fetch(id);
  } catch {
    throw new Error(`Server ${id} not found (is the bot in it?)`);
  }
}

/** Optional guild (null in DMs). */
export async function maybeGuild(ctx: ExecContext): Promise<any | null> {
  try {
    return await getGuild(ctx);
  } catch {
    return null;
  }
}

export async function getChannel(ctx: ExecContext, key = 'channel', opts: { fallbackCurrent?: boolean } = {}): Promise<any> {
  const rawVal = ctx.value(key);
  let id = toId(rawVal);
  const current = ctx.run.discord.channel;
  if (!id && opts.fallbackCurrent !== false) {
    if (current) return current;
    id = toId((ctx.run.scope.channel as any)?.id);
  }
  if (!id) throw new Error('No channel given and the flow has no current channel.');
  if (current?.id === id) return current;
  const client = ctx.run.services.client;
  if (!isSnowflake(id)) {
    // channel name lookup in the current guild
    const guild = await maybeGuild(ctx);
    const name = id.replace(/^#/, '').toLowerCase();
    const found = guild?.channels?.cache?.find((c: any) => c.name?.toLowerCase() === name);
    if (found) return found;
    throw new Error(`Channel "${id}" not found`);
  }
  if (!client) throw new Error('Discord client is not available');
  const cached = client.channels?.cache?.get(id);
  if (cached) return cached;
  try {
    const ch = await client.channels.fetch(id);
    if (!ch) throw new Error('not found');
    return ch;
  } catch {
    throw new Error(`Channel ${id} not found or the bot cannot see it`);
  }
}

export async function getTextChannel(ctx: ExecContext, key = 'channel'): Promise<any> {
  const ch = await getChannel(ctx, key);
  if (typeof ch.isTextBased === 'function' ? !ch.isTextBased() : typeof ch.send !== 'function') throw new Error(`Channel ${ch.name ?? ch.id} is not a text channel`);
  return ch;
}

/** Message from `messageKey` (ID or link) in channel `channelKey`. */
export async function getMessage(ctx: ExecContext, channelKey = 'channel', messageKey = 'message'): Promise<any> {
  const rawMsg = ctx.value(messageKey);
  if (rawMsg && typeof rawMsg === 'object' && typeof (rawMsg as any).edit === 'function') return rawMsg;
  const text = typeof rawMsg === 'string' ? rawMsg : '';
  const link = text.match(/channels\/(?:@me|\d+)\/(\d+)\/(\d+)/);
  const msgId = link ? link[2] : toId(rawMsg);
  if (!msgId) throw new Error('No message given');
  const cur = ctx.run.discord.message;
  if (cur?.id === msgId) return cur;
  const respMsg = ctx.run.responder?.replyMessage;
  if (respMsg?.id === msgId) return respMsg;
  let channel: any;
  if (link) {
    const client = requireClient(ctx);
    channel = client.channels.cache.get(link[1]) ?? (await client.channels.fetch(link[1]).catch(() => null));
    if (!channel) throw new Error(`Channel ${link[1]} not found`);
  } else channel = await getTextChannel(ctx, channelKey);
  try {
    return await channel.messages.fetch(msgId);
  } catch {
    throw new Error(`Message ${msgId} not found in #${channel.name ?? channel.id}`);
  }
}

export async function getMember(ctx: ExecContext, key = 'user', guild?: any): Promise<any> {
  const g = guild ?? (await getGuild(ctx));
  let id = ctx.id(key);
  if (!id) id = toId((ctx.run.scope.user as any)?.id);
  if (!id) throw new Error('No member given');
  const cur = ctx.run.discord.member;
  if (cur?.id === id && (cur.guild?.id ?? g.id) === g.id) return cur;
  if (!isSnowflake(id)) {
    const res = await g.members.fetch({ query: id, limit: 1 }).catch(() => null);
    const found = res?.first?.();
    if (found) return found;
    throw new Error(`Member "${id}" not found`);
  }
  try {
    return await g.members.fetch(id);
  } catch {
    throw new Error(`User ${id} is not a member of ${g.name ?? 'this server'}`);
  }
}

export async function getUser(ctx: ExecContext, key = 'user'): Promise<any> {
  let id = ctx.id(key);
  if (!id) id = toId((ctx.run.scope.user as any)?.id);
  if (!id) throw new Error('No user given');
  const cur = ctx.run.discord.user;
  if (cur?.id === id) return cur;
  const client = requireClient(ctx);
  try {
    return await client.users.fetch(id);
  } catch {
    throw new Error(`User ${id} not found`);
  }
}

export async function resolveRole(_ctx: ExecContext, value: unknown, guild: any): Promise<any> {
  const id = toId(value);
  if (!id) throw new Error('No role given');
  if (isSnowflake(id)) {
    const r = guild.roles.cache.get(id) ?? (await guild.roles.fetch(id).catch(() => null));
    if (r) return r;
    throw new Error(`Role ${id} not found`);
  }
  const name = id.replace(/^@/, '').toLowerCase();
  if (name === 'everyone') return guild.roles.everyone;
  let found = guild.roles.cache.find((r: any) => r.name?.toLowerCase() === name);
  if (!found) {
    await guild.roles.fetch().catch(() => null);
    found = guild.roles.cache.find((r: any) => r.name?.toLowerCase() === name);
  }
  if (!found) throw new Error(`Role "${id}" not found`);
  return found;
}

export async function getRole(ctx: ExecContext, key = 'role', guild?: any): Promise<any> {
  const g = guild ?? (await getGuild(ctx));
  return resolveRole(ctx, ctx.value(key), g);
}

/** Parse an emoji string into the shape discord.js accepts for reactions/components. */
export function parseEmoji(input: string): { id?: string; name?: string; animated?: boolean } | null {
  const s = input.trim();
  if (!s) return null;
  const m = s.match(/^<(a?):([\w~-]+):(\d+)>$/);
  if (m) return { id: m[3], name: m[2], animated: m[1] === 'a' };
  if (/^\d{15,22}$/.test(s)) return { id: s };
  return { name: s };
}

/** Emoji identifier for reactions: "<:name:id>" → "name:id", unicode as-is. */
export function reactionIdentifier(input: string): string {
  const e = parseEmoji(input);
  if (!e) return '';
  if (e.id) return e.name ? `${e.animated ? 'a:' : ''}${e.name}:${e.id}` : e.id;
  return e.name ?? '';
}

export function reason(ctx: ExecContext): string | undefined {
  const r = ctx.def.fields.some((f) => f.key === 'reason') ? ctx.str('reason').trim() : '';
  return r ? r.slice(0, 512) : undefined;
}
