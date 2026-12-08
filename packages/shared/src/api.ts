/**
 * REST API contract between apps/web and apps/server.
 * All routes are under /api, JSON in/out, auth via httpOnly cookie `genius_session`.
 * Errors: non-2xx with body ApiErrorBody. Timestamps are ISO strings.
 *
 * AUTH
 *   POST   /api/auth/register            RegisterBody            -> { user: User }   (sets cookie)
 *   POST   /api/auth/login               LoginBody               -> { user: User }   (sets cookie)
 *   POST   /api/auth/logout                                      -> { ok: true }
 *   GET    /api/auth/me                                          -> { user: User }   | 401
 *   PATCH  /api/auth/me                  UpdateMeBody            -> { user: User }
 *
 * OVERVIEW
 *   GET    /api/overview                                         -> Overview
 *
 * BOTS (owner-scoped)
 *   GET    /api/bots                                             -> Bot[]
 *   POST   /api/bots                     CreateBotBody           -> Bot
 *   GET    /api/bots/:botId                                      -> Bot
 *   PATCH  /api/bots/:botId              UpdateBotBody           -> Bot   (token is validated against Discord)
 *   DELETE /api/bots/:botId                                      -> { ok: true }
 *   POST   /api/bots/:botId/start                                -> Bot
 *   POST   /api/bots/:botId/stop                                 -> Bot
 *   POST   /api/bots/:botId/restart                              -> Bot
 *   GET    /api/bots/:botId/stats                                -> BotStats
 *   GET    /api/bots/:botId/logs?limit=200&level=                -> LogEntry[]   (oldest first)
 *   DELETE /api/bots/:botId/logs                                 -> { ok: true }
 *   GET    /api/bots/:botId/events     (Server-Sent Events)      events: "log" (LogEntry), "status" (BotStatusEvent), "stats" (BotStats)
 *
 * DISCORD LOOKUPS (proxied with the bot token; for editor pickers; empty arrays if no token)
 *   GET    /api/bots/:botId/discord/guilds                       -> DiscordGuildLite[]
 *   GET    /api/bots/:botId/discord/guilds/:guildId/channels     -> DiscordChannelLite[]
 *   GET    /api/bots/:botId/discord/guilds/:guildId/roles        -> DiscordRoleLite[]
 *
 * FLOWS (commands & events)
 *   GET    /api/bots/:botId/flows                                -> FlowSummary[]
 *   POST   /api/bots/:botId/flows        CreateFlowBody          -> Flow
 *   GET    /api/flows/:flowId                                    -> Flow
 *   PATCH  /api/flows/:flowId            UpdateFlowBody          -> Flow   (hot-reloads a running bot)
 *   DELETE /api/flows/:flowId                                    -> { ok: true }
 *   POST   /api/flows/:flowId/duplicate                          -> Flow
 *
 * BOT DATABASE (persistent key/value store used by database blocks)
 *   GET    /api/bots/:botId/data?scope=&q=&limit=&offset=        -> { entries: KvEntry[]; total: number }
 *   PUT    /api/bots/:botId/data         PutKvBody               -> KvEntry
 *   DELETE /api/bots/:botId/data/:entryId                        -> { ok: true }
 *   DELETE /api/bots/:botId/data         (clear all)             -> { ok: true }
 *
 * MARKETPLACE
 *   GET    /api/marketplace?q=&tag=&kind=&sort=popular|new|installs&limit=&offset=
 *                                                                -> { items: MarketplaceItemSummary[]; total: number }
 *   GET    /api/marketplace/tags                                 -> { tag: string; count: number }[]
 *   GET    /api/marketplace/mine                                 -> MarketplaceItemSummary[]
 *   GET    /api/marketplace/:itemId                              -> MarketplaceItem
 *   POST   /api/marketplace              PublishBody             -> MarketplaceItem
 *   PATCH  /api/marketplace/:itemId      UpdateListingBody       -> MarketplaceItem   (author only)
 *   DELETE /api/marketplace/:itemId                              -> { ok: true }       (author only)
 *   POST   /api/marketplace/:itemId/like                         -> { liked: boolean; likes: number }   (toggle)
 *   POST   /api/marketplace/:itemId/install  InstallBody         -> Flow
 */

import type { FlowGraph } from './graph';

export interface ApiErrorBody {
  error: string;
  /** Optional field-level messages for forms. */
  fields?: Record<string, string>;
}

/* ───────── users ───────── */

export interface User {
  id: string;
  email: string;
  username: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface RegisterBody {
  email: string;
  username: string;
  password: string;
}

export interface LoginBody {
  email: string;
  password: string;
}

export interface UpdateMeBody {
  username?: string;
  avatarUrl?: string | null;
  currentPassword?: string;
  newPassword?: string;
}

/* ───────── bots / hosting ───────── */

export type BotStatus = 'stopped' | 'starting' | 'running' | 'error';

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'invisible';
export type ActivityType = 'Playing' | 'Streaming' | 'Listening' | 'Watching' | 'Competing' | 'Custom';

export interface BotPresence {
  status: PresenceStatus;
  activityType: ActivityType | null;
  activityText: string;
  /** Only for Streaming. */
  streamUrl?: string;
}

export interface Bot {
  id: string;
  name: string;
  /** From Discord once a token is set. */
  applicationId: string | null;
  discordUsername: string | null;
  avatarUrl: string | null;
  hasToken: boolean;
  status: BotStatus;
  /** Last error message when status === 'error'. */
  statusMessage: string | null;
  presence: BotPresence;
  /** Restart automatically if the process crashes. */
  autoRestart: boolean;
  /** Start this bot when the server boots (keeps hosted bots online). */
  autoStart: boolean;
  /** Optional guild for instant slash-command registration while developing. */
  devGuildId: string | null;
  flowCount: number;
  startedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBotBody {
  name: string;
  token?: string;
}

export interface UpdateBotBody {
  name?: string;
  /** Empty string clears the token. */
  token?: string;
  presence?: BotPresence;
  autoRestart?: boolean;
  autoStart?: boolean;
  devGuildId?: string | null;
}

export interface BotStats {
  status: BotStatus;
  uptimeMs: number;
  guildCount: number;
  userCount: number;
  pingMs: number | null;
  /** Total flow runs since the process started. */
  executions: number;
  errors: number;
  memoryMb: number | null;
  /** Commands registered with Discord. */
  commandsRegistered: number;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id?: number;
  /** epoch ms */
  ts: number;
  level: LogLevel;
  message: string;
  flowId?: string;
  nodeId?: string;
}

export interface BotStatusEvent {
  status: BotStatus;
  statusMessage: string | null;
}

export interface DiscordGuildLite {
  id: string;
  name: string;
  iconUrl: string | null;
}

export interface DiscordChannelLite {
  id: string;
  name: string;
  /** discord.js ChannelType name, e.g. "GuildText". */
  type: string;
  parentId: string | null;
  position: number;
}

export interface DiscordRoleLite {
  id: string;
  name: string;
  color: string;
  position: number;
  managed: boolean;
}

/* ───────── flows ───────── */

/** 'command' = slash/context-menu command flows; 'event' = everything else. Derived from the trigger. */
export type FlowKind = 'command' | 'event';

export interface FlowSummary {
  id: string;
  botId: string;
  name: string;
  description: string;
  kind: FlowKind;
  /** BlockDef.type of the trigger node, or null if the graph has none yet. */
  triggerType: string | null;
  enabled: boolean;
  nodeCount: number;
  /** If installed from / published to the marketplace. */
  marketplaceItemId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Flow extends FlowSummary {
  graph: FlowGraph;
}

export interface CreateFlowBody {
  name: string;
  description?: string;
  /** Pre-populates the graph with this trigger block if no graph given. */
  triggerType?: string;
  graph?: FlowGraph;
}

export interface UpdateFlowBody {
  name?: string;
  description?: string;
  enabled?: boolean;
  graph?: FlowGraph;
}

/* ───────── bot database ───────── */

export type KvScope = 'global' | 'guild' | 'user' | 'member' | 'channel';

export interface KvEntry {
  id: number;
  scope: KvScope;
  /** '' for global, guildId, userId, "guildId:userId" for member, channelId. */
  scopeId: string;
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface PutKvBody {
  scope: KvScope;
  scopeId: string;
  key: string;
  value: unknown;
}

/* ───────── marketplace ───────── */

export interface MarketplaceAuthor {
  id: string;
  username: string;
  avatarUrl: string | null;
}

export interface MarketplaceItemSummary {
  id: string;
  name: string;
  description: string;
  tags: string[];
  kind: FlowKind;
  triggerType: string | null;
  /** Distinct block types used — shown as chips. */
  blockTypes: string[];
  nodeCount: number;
  author: MarketplaceAuthor;
  installs: number;
  likes: number;
  likedByMe: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MarketplaceItem extends MarketplaceItemSummary {
  /** Long-form markdown readme. */
  readme: string;
  graph: FlowGraph;
}

export interface PublishBody {
  flowId: string;
  name: string;
  description: string;
  readme?: string;
  tags: string[];
}

export interface UpdateListingBody {
  name?: string;
  description?: string;
  readme?: string;
  tags?: string[];
  /** Re-snapshot the graph from this flow and bump version. */
  flowId?: string;
}

export interface InstallBody {
  botId: string;
}

/* ───────── overview ───────── */

export interface Overview {
  bots: number;
  botsRunning: number;
  flows: number;
  executions24h: number;
  errors24h: number;
  published: number;
  installsReceived: number;
}
