/* eslint-disable @typescript-eslint/no-explicit-any */
import { Events, type Client } from 'discord.js';
import type { BotRuntime, DispatchInput, TriggerEntry } from './bot';
import { modalValues } from './executors/messages';
import {
  baseScope,
  channelTypeName,
  serializeAttachment,
  serializeChannel,
  serializeGuild,
  serializeInteraction,
  serializeMember,
  serializeMessage,
  serializeRole,
  serializeUser,
  serializeUserWithMember,
} from './engine/serialize';
import { toId } from './engine/values';

/* ───────────────────────── matching helpers ───────────────────────── */

const s = (v: unknown) => (v === undefined || v === null ? '' : String(v));

function channelMatches(filter: unknown, channel: any): boolean {
  const id = toId(filter);
  if (!id) return true;
  return channel?.id === id || channel?.parentId === id;
}

/** Match text against a message filter; returns false or regex groups/true. */
function textMatches(data: Record<string, any>, content: string): false | { match?: string[] } {
  const type = s(data.matchType) || 'any';
  if (type === 'any') return {};
  const pattern = s(data.pattern);
  if (!pattern) return {};
  const cs = !!data.caseSensitive;
  if (type === 'regex') {
    let re: RegExp;
    try {
      re = new RegExp(pattern, cs ? '' : 'i');
    } catch {
      return false;
    }
    const m = content.match(re);
    return m ? { match: [...m] } : false;
  }
  const a = cs ? content : content.toLowerCase();
  const b = cs ? pattern : pattern.toLowerCase();
  const ok = type === 'exact' ? a.trim() === b.trim() : type === 'starts_with' ? a.startsWith(b) : type === 'ends_with' ? a.endsWith(b) : a.includes(b);
  return ok ? {} : false;
}

/** Custom ID match; returns suffix info or false. */
function customIdMatches(data: Record<string, any>, customId: string): false | { suffix: string; args: string[] } {
  const want = s(data.customId);
  if (!want) return false;
  const mode = s(data.match) || 'exact';
  if (mode === 'prefix') {
    if (!customId.startsWith(want)) return false;
    const suffix = customId.slice(want.length).replace(/^[:_-]/, '');
    return { suffix, args: suffix ? suffix.split(':') : [] };
  }
  if (mode === 'regex') {
    try {
      const m = customId.match(new RegExp(want));
      return m ? { suffix: m.slice(1).join(':'), args: m.slice(1) } : false;
    } catch {
      return false;
    }
  }
  return customId === want ? { suffix: '', args: [] } : false;
}

function emojiMatches(filter: unknown, emoji: any): boolean {
  const f = s(filter).trim();
  if (!f) return true;
  const custom = f.match(/<a?:([\w~-]+):(\d+)>/);
  if (custom) return emoji?.id === custom[2];
  if (/^\d{15,22}$/.test(f)) return emoji?.id === f;
  return emoji?.name === f || emoji?.toString?.() === f || (emoji?.id && emoji?.name === f.replace(/:/g, ''));
}

/* ───────────────────────── wiring ───────────────────────── */

export function attachEvents(rt: BotRuntime, client: Client): void {
  const each = (type: string, fn: (t: TriggerEntry) => DispatchInput | null | undefined) => {
    for (const entry of rt.triggersOf(type)) {
      let input: DispatchInput | null | undefined;
      try {
        input = fn(entry);
      } catch (e) {
        rt.log('error', `Trigger "${entry.flow.name}" failed to match: ${(e as Error).message}`, { flowId: entry.flow.id });
        continue;
      }
      if (input) void rt.runEntry(entry, input);
    }
  };
  const safe =
    <A extends unknown[]>(name: string, fn: (...args: A) => unknown) =>
    (...args: A) => {
      Promise.resolve()
        .then(() => fn(...args))
        .catch((e) => rt.log('error', `Error handling ${name}: ${(e as Error).message}`));
    };

  client.on(Events.ClientReady, safe('ready', () => rt.onReady()));

  /* messages */
  client.on(
    Events.MessageCreate,
    safe('messageCreate', async (msg: any) => {
      rt.handleMessage(msg);
      const refs = { user: msg.author, member: msg.member, guild: msg.guild, channel: msg.channel, message: msg };
      const content = s(msg.content);
      each('trigger.message_create', (t) => {
        if (t.data.ignoreBots && msg.author?.bot) return null;
        if (msg.author?.id === client.user?.id) return null;
        if (!msg.guild && !t.data.allowDMs) return null;
        if (!channelMatches(t.data.channel, msg.channel)) return null;
        const m = textMatches(t.data, content);
        if (!m) return null;
        return { scope: { ...baseScope(refs), event: { match: m.match ?? [] } }, discord: refs };
      });
      each('trigger.prefix_command', (t) => {
        if (t.data.ignoreBots !== false && msg.author?.bot) return null;
        if (msg.author?.id === client.user?.id) return null;
        if (!msg.guild && !t.data.allowDMs) return null;
        const prefix = s(t.data.prefix);
        if (!prefix || !content.startsWith(prefix)) return null;
        const rest = content.slice(prefix.length);
        const [word = '', ...args] = rest.trim().split(/\s+/);
        const names = [s(t.data.name), ...s(t.data.aliases).split(',')].map((x) => x.trim()).filter(Boolean);
        const cs = !!t.data.caseSensitive;
        const hit = names.find((n) => (cs ? n === word : n.toLowerCase() === word.toLowerCase()));
        if (!hit || rest.startsWith(' ')) return null;
        const argsText = rest.trim().slice(word.length).trim();
        return { scope: { ...baseScope(refs), event: { args, argsText, command: word } }, discord: refs };
      });
    }),
  );

  client.on(
    Events.MessageUpdate,
    safe('messageUpdate', async (oldMsg: any, newMsg: any) => {
      if (!rt.triggersOf('trigger.message_update').length) return;
      if (newMsg.partial) newMsg = await newMsg.fetch().catch(() => newMsg);
      if (!oldMsg.partial && oldMsg.content === newMsg.content) return; // embed resolution etc.
      const refs = { user: newMsg.author, member: newMsg.member, guild: newMsg.guild, channel: newMsg.channel, message: newMsg };
      each('trigger.message_update', (t) => {
        if (t.data.ignoreBots && newMsg.author?.bot) return null;
        if (!channelMatches(t.data.channel, newMsg.channel)) return null;
        return { scope: { ...baseScope(refs), event: { oldMessage: oldMsg.partial ? { id: oldMsg.id, content: '' } : serializeMessage(oldMsg) } }, discord: refs };
      });
    }),
  );

  client.on(
    Events.MessageDelete,
    safe('messageDelete', (msg: any) => {
      const refs = { user: msg.author ?? undefined, guild: msg.guild, channel: msg.channel, message: msg };
      each('trigger.message_delete', (t) => {
        if (t.data.ignoreBots && msg.author?.bot) return null;
        if (!channelMatches(t.data.channel, msg.channel)) return null;
        return { scope: baseScope(refs), discord: { guild: msg.guild, channel: msg.channel, user: msg.author ?? undefined } };
      });
    }),
  );

  /* reactions */
  const onReaction = (type: 'trigger.reaction_add' | 'trigger.reaction_remove') =>
    safe(type, async (reaction: any, user: any) => {
      if (!rt.triggersOf(type).length) return;
      if (reaction.partial) reaction = await reaction.fetch().catch(() => reaction);
      if (user.partial) user = await user.fetch().catch(() => user);
      const message = reaction.message?.partial ? await reaction.message.fetch().catch(() => reaction.message) : reaction.message;
      const guild = message?.guild ?? null;
      const member = guild ? await guild.members.fetch(user.id).catch(() => null) : null;
      const refs = { user, member, guild, channel: message?.channel, message };
      const event = {
        reaction: {
          emoji: reaction.emoji?.toString?.() ?? reaction.emoji?.name ?? '',
          emojiName: reaction.emoji?.name ?? '',
          emojiId: reaction.emoji?.id ?? '',
          count: reaction.count ?? 0,
        },
      };
      each(type, (t) => {
        if (t.data.ignoreBots && user.bot) return null;
        if (user.id === client.user?.id) return null;
        if (!emojiMatches(t.data.emoji, reaction.emoji)) return null;
        const mid = toId(t.data.message);
        if (mid && message?.id !== mid) return null;
        if (!channelMatches(t.data.channel, message?.channel)) return null;
        return { scope: { ...baseScope(refs), event }, discord: refs };
      });
    });
  client.on(Events.MessageReactionAdd, onReaction('trigger.reaction_add'));
  client.on(Events.MessageReactionRemove, onReaction('trigger.reaction_remove'));

  /* members */
  client.on(
    Events.GuildMemberAdd,
    safe('guildMemberAdd', (member: any) => {
      const refs = { user: member.user, member, guild: member.guild, channel: member.guild?.systemChannel ?? undefined };
      each('trigger.member_join', (t) => (t.data.ignoreBots && member.user?.bot ? null : { scope: baseScope(refs), discord: refs }));
    }),
  );
  client.on(
    Events.GuildMemberRemove,
    safe('guildMemberRemove', (member: any) => {
      const refs = { user: member.user, member, guild: member.guild, channel: member.guild?.systemChannel ?? undefined };
      each('trigger.member_leave', (t) => (t.data.ignoreBots && member.user?.bot ? null : { scope: baseScope(refs), discord: refs }));
    }),
  );
  client.on(
    Events.GuildMemberUpdate,
    safe('guildMemberUpdate', (oldM: any, newM: any) => {
      if (!rt.triggersOf('trigger.member_update').length) return;
      const changes: { change: string; role?: any }[] = [];
      if (!oldM.partial) {
        for (const [id, role] of newM.roles.cache) if (!oldM.roles.cache.has(id)) changes.push({ change: 'role_added', role });
        for (const [id, role] of oldM.roles.cache) if (!newM.roles.cache.has(id)) changes.push({ change: 'role_removed', role });
        if (oldM.nickname !== newM.nickname) changes.push({ change: 'nickname_changed' });
        if (!oldM.premiumSince && newM.premiumSince) changes.push({ change: 'boosted' });
        if (oldM.premiumSince && !newM.premiumSince) changes.push({ change: 'unboosted' });
        const was = oldM.communicationDisabledUntilTimestamp ?? 0;
        const now = newM.communicationDisabledUntilTimestamp ?? 0;
        if (now > Date.now() && now !== was) changes.push({ change: 'timeout_added' });
        if (was > Date.now() && !now) changes.push({ change: 'timeout_removed' });
      }
      const refs = { user: newM.user, member: newM, guild: newM.guild };
      for (const entry of rt.triggersOf('trigger.member_update')) {
        const want = s(entry.data.change) || 'any';
        const roleFilter = toId(entry.data.role);
        const matching =
          want === 'any'
            ? changes.slice(0, 1).concat(changes.length ? [] : oldM.partial ? [{ change: 'unknown' }] : [])
            : changes.filter((c) => c.change === want && (!roleFilter || c.role?.id === roleFilter));
        for (const c of matching) {
          void rt.runEntry(entry, {
            scope: {
              ...baseScope(refs),
              event: {
                change: c.change,
                role: c.role ? serializeRole(c.role) : null,
                oldMember: oldM.partial ? null : serializeMember(oldM),
                oldNickname: oldM.partial ? '' : (oldM.nickname ?? ''),
                newNickname: newM.nickname ?? '',
              },
            },
            discord: refs,
          });
        }
      }
    }),
  );

  /* bans */
  client.on(
    Events.GuildBanAdd,
    safe('guildBanAdd', async (ban: any) => {
      if (!rt.triggersOf('trigger.ban_add').length) return;
      const full = ban.partial ? await ban.fetch().catch(() => ban) : ban;
      const refs = { user: full.user, guild: full.guild };
      each('trigger.ban_add', () => ({ scope: { ...baseScope(refs), event: { reason: full.reason ?? '' } }, discord: refs }));
    }),
  );
  client.on(
    Events.GuildBanRemove,
    safe('guildBanRemove', (ban: any) => {
      const refs = { user: ban.user, guild: ban.guild };
      each('trigger.ban_remove', () => ({ scope: baseScope(refs), discord: refs }));
    }),
  );

  /* channels */
  const channelTypeOk = (data: Record<string, any>, ch: any) => {
    const types = Array.isArray(data.channelTypes) ? data.channelTypes : [];
    return !types.length || types.includes(channelTypeName(ch?.type));
  };
  client.on(
    Events.ChannelCreate,
    safe('channelCreate', (ch: any) => {
      const refs = { guild: ch.guild, channel: ch };
      each('trigger.channel_create', (t) => (channelTypeOk(t.data, ch) ? { scope: baseScope(refs), discord: refs } : null));
    }),
  );
  client.on(
    Events.ChannelDelete,
    safe('channelDelete', (ch: any) => {
      if (!ch.guild) return;
      const refs = { guild: ch.guild, channel: ch };
      each('trigger.channel_delete', (t) => (channelTypeOk(t.data, ch) ? { scope: baseScope(refs), discord: { guild: ch.guild } } : null));
    }),
  );
  client.on(
    Events.ChannelUpdate,
    safe('channelUpdate', (oldCh: any, ch: any) => {
      if (!ch.guild) return;
      const refs = { guild: ch.guild, channel: ch };
      each('trigger.channel_update', (t) => (channelTypeOk(t.data, ch) ? { scope: { ...baseScope(refs), event: { oldChannel: serializeChannel(oldCh) } }, discord: refs } : null));
    }),
  );

  /* roles */
  client.on(
    Events.GuildRoleCreate,
    safe('roleCreate', (role: any) => {
      each('trigger.role_create', () => ({ scope: { guild: serializeGuild(role.guild), event: { role: serializeRole(role) } }, discord: { guild: role.guild } }));
    }),
  );
  client.on(
    Events.GuildRoleDelete,
    safe('roleDelete', (role: any) => {
      each('trigger.role_delete', () => ({ scope: { guild: serializeGuild(role.guild), event: { role: serializeRole(role) } }, discord: { guild: role.guild } }));
    }),
  );
  client.on(
    Events.GuildRoleUpdate,
    safe('roleUpdate', (oldRole: any, role: any) => {
      each('trigger.role_update', () => ({
        scope: { guild: serializeGuild(role.guild), event: { role: serializeRole(role), oldRole: serializeRole(oldRole) } },
        discord: { guild: role.guild },
      }));
    }),
  );

  /* threads */
  client.on(
    Events.ThreadCreate,
    safe('threadCreate', async (thread: any, newlyCreated: boolean) => {
      if (!newlyCreated || !rt.triggersOf('trigger.thread_create').length) return;
      const owner = thread.ownerId ? await client.users.fetch(thread.ownerId).catch(() => null) : null;
      const member = owner && thread.guild ? await thread.guild.members.fetch(owner.id).catch(() => null) : null;
      const refs = { user: owner, member, guild: thread.guild, channel: thread };
      each('trigger.thread_create', (t) => {
        const parent = toId(t.data.parent);
        if (parent && thread.parentId !== parent) return null;
        return { scope: { ...baseScope(refs), event: { thread: { ...serializeChannel(thread), ownerId: thread.ownerId ?? null }, parent: serializeChannel(thread.parent) } }, discord: refs };
      });
    }),
  );

  /* voice */
  client.on(
    Events.VoiceStateUpdate,
    safe('voiceStateUpdate', (oldS: any, newS: any) => {
      const member = newS.member ?? oldS.member;
      if (!member) return;
      let type: string | null = null;
      if (!oldS.channelId && newS.channelId) type = 'trigger.voice_join';
      else if (oldS.channelId && !newS.channelId) type = 'trigger.voice_leave';
      else if (oldS.channelId && newS.channelId && oldS.channelId !== newS.channelId) type = 'trigger.voice_move';
      if (!type) return;
      const channel = type === 'trigger.voice_leave' ? oldS.channel : newS.channel;
      const refs = { user: member.user, member, guild: newS.guild ?? oldS.guild, channel };
      const event = { oldChannel: oldS.channel ? serializeChannel(oldS.channel) : null, newChannel: newS.channel ? serializeChannel(newS.channel) : null };
      each(type, (t) => {
        if (t.data.ignoreBots && member.user?.bot) return null;
        const f = toId(t.data.channel);
        if (f && !(channel?.id === f || (type === 'trigger.voice_move' && oldS.channelId === f))) return null;
        return { scope: { ...baseScope(refs), event }, discord: refs };
      });
    }),
  );

  /* guilds */
  client.on(
    Events.GuildCreate,
    safe('guildCreate', (guild: any) => {
      each('trigger.guild_join', () => ({ scope: { guild: serializeGuild(guild) }, discord: { guild, channel: guild.systemChannel ?? undefined } }));
    }),
  );
  client.on(
    Events.GuildDelete,
    safe('guildDelete', (guild: any) => {
      if (guild.available === false) return; // outage, not removal
      each('trigger.guild_leave', () => ({ scope: { guild: serializeGuild(guild) }, discord: {} }));
    }),
  );

  /* invites & scheduled events */
  client.on(
    Events.InviteCreate,
    safe('inviteCreate', (invite: any) => {
      const refs = { user: invite.inviter ?? undefined, guild: invite.guild, channel: invite.channel };
      each('trigger.invite_create', () => ({
        scope: {
          ...baseScope(refs),
          event: {
            invite: {
              code: invite.code,
              url: invite.url,
              inviterId: invite.inviterId ?? invite.inviter?.id ?? null,
              maxUses: invite.maxUses ?? 0,
              maxAge: invite.maxAge ?? 0,
              expiresAt: invite.expiresAt?.toISOString?.() ?? '',
              temporary: !!invite.temporary,
            },
          },
        },
        discord: { guild: invite.guild ?? undefined, channel: invite.channel ?? undefined, user: invite.inviter ?? undefined },
      }));
    }),
  );
  client.on(
    Events.GuildScheduledEventCreate,
    safe('scheduledEventCreate', (ev: any) => {
      const refs = { user: ev.creator ?? undefined, guild: ev.guild };
      each('trigger.scheduled_event_create', () => ({
        scope: {
          ...baseScope(refs),
          event: {
            scheduledEvent: {
              id: ev.id,
              name: ev.name,
              description: ev.description ?? '',
              startAt: ev.scheduledStartAt?.toISOString?.() ?? null,
              endAt: ev.scheduledEndAt?.toISOString?.() ?? null,
              url: ev.url ?? null,
              channelId: ev.channelId ?? null,
              location: ev.entityMetadata?.location ?? null,
            },
          },
        },
        discord: { guild: ev.guild ?? undefined },
      }));
    }),
  );

  /* interactions */
  client.on(
    Events.InteractionCreate,
    safe('interactionCreate', async (ix: any) => {
      const refs = { user: ix.user, member: ix.member && typeof ix.member.roles?.cache === 'object' ? ix.member : undefined, guild: ix.guild ?? undefined, channel: ix.channel ?? undefined };
      const scopeBase = () => ({ ...baseScope(refs), interaction: serializeInteraction(ix) });

      if (ix.isAutocomplete?.()) {
        await ix.respond([]).catch(() => undefined);
        return;
      }

      if (ix.isChatInputCommand?.()) {
        const group = ix.options.getSubcommandGroup(false);
        const sub = ix.options.getSubcommand(false);
        const key = `slash:${[ix.commandName, group, sub].filter(Boolean).join(' ')}`;
        const route = rt.commandRoutes.get(key);
        if (!route) return void rt.log('warn', `Received unknown command /${key.slice(6)} (it may have been removed; commands sync shortly).`);
        const entry = rt.triggersOf('trigger.slash_command').find((t) => t.flow.id === route.flow.id);
        if (!entry) return;
        const option: Record<string, unknown> = {};
        const flatten = (list: readonly any[]) => {
          for (const o of list ?? []) {
            if (o.type === 1 || o.type === 2) flatten(o.options ?? []);
            else option[o.name] = optionValue(o);
          }
        };
        flatten(ix.options.data);
        void rt.runEntry(entry, { scope: { ...scopeBase(), option }, discord: { ...refs, interaction: ix }, autoDefer: { mode: 'reply', ephemeral: !!entry.data.ephemeral } });
        return;
      }

      if (ix.isUserContextMenuCommand?.() || ix.isMessageContextMenuCommand?.()) {
        const isUser = ix.isUserContextMenuCommand();
        const route = rt.commandRoutes.get(`${isUser ? 'user' : 'message'}:${ix.commandName}`);
        if (!route) return;
        const entry = rt.triggersOf(isUser ? 'trigger.user_context_menu' : 'trigger.message_context_menu').find((t) => t.flow.id === route.flow.id);
        if (!entry) return;
        const extra: Record<string, unknown> = {};
        const discord: Record<string, unknown> = { ...refs, interaction: ix };
        if (isUser) {
          extra.event = { target: serializeUserWithMember(ix.targetUser, ix.targetMember?.roles?.cache ? ix.targetMember : null), targetMember: ix.targetMember?.roles?.cache ? serializeMember(ix.targetMember) : null };
        } else {
          extra.message = serializeMessage(ix.targetMessage);
          extra.event = { targetAuthor: serializeUser(ix.targetMessage?.author) };
          discord.message = ix.targetMessage;
        }
        void rt.runEntry(entry, { scope: { ...scopeBase(), ...extra }, discord, autoDefer: { mode: 'reply', ephemeral: !!entry.data.ephemeral } });
        return;
      }

      if (ix.isButton?.() || ix.isAnySelectMenu?.()) {
        if (rt.handleComponent(ix)) return;
        const type = ix.isButton() ? 'trigger.button_click' : 'trigger.select_menu';
        for (const entry of rt.triggersOf(type)) {
          const m = customIdMatches(entry.data, s(ix.customId));
          if (!m) continue;
          const values = Array.isArray(ix.values) ? [...ix.values] : [];
          const msgRefs = { ...refs, message: ix.message };
          void rt.runEntry(entry, {
            scope: { ...scopeBase(), message: serializeMessage(ix.message), event: { suffix: m.suffix, args: m.args, value: values[0] ?? '' } },
            discord: { ...msgRefs, interaction: ix },
            autoDefer: entry.data.ephemeral ? { mode: 'reply', ephemeral: true } : { mode: 'update', ephemeral: false },
          });
          return; // first matching flow handles the interaction
        }
        return;
      }

      if (ix.isModalSubmit?.()) {
        if (rt.handleModal(ix)) return;
        for (const entry of rt.triggersOf('trigger.modal_submit')) {
          const m = customIdMatches(entry.data, s(ix.customId));
          if (!m) continue;
          void rt.runEntry(entry, {
            scope: { ...scopeBase(), modal: modalValues(ix), message: ix.message ? serializeMessage(ix.message) : {}, event: { suffix: m.suffix, args: m.args } },
            discord: { ...refs, message: ix.message ?? undefined, interaction: ix },
            autoDefer: { mode: 'reply', ephemeral: !!entry.data.ephemeral },
          });
          return;
        }
      }
    }),
  );
}

/** Slash command option → template value (objects for user/channel/role/attachment). */
function optionValue(o: any): unknown {
  switch (o.type) {
    case 6:
      return serializeUserWithMember(o.user, o.member?.roles?.cache ? o.member : null);
    case 7:
      return serializeChannel(o.channel);
    case 8:
      return serializeRole(o.role);
    case 9:
      return o.user ? serializeUserWithMember(o.user, o.member?.roles?.cache ? o.member : null) : o.role ? serializeRole(o.role) : o.value;
    case 11:
      return o.attachment ? serializeAttachment(o.attachment) : null;
    default:
      return o.value;
  }
}
