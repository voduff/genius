/* eslint-disable @typescript-eslint/no-explicit-any */
import { Client, Events, Routes } from 'discord.js';
import type { BotPresence, BotStatus, BotStats, FlowNode, LogEntry, LogLevel, RuntimeFlow, BotRuntimeConfig } from '@genius/shared';
import { getBlock } from '@genius/shared';
import { attachEvents } from './events';
import { type AutoDeferOptions } from './engine/respond';
import { Run } from './engine/run';
import { baseScope } from './engine/serialize';
import { DEFAULT_LIMITS, type CollectorHub, type DiscordRefs, type EngineServices, type RunLimits } from './engine/types';
import { buildCommands, commandsHash, triggerOf, type CommandRoute } from './services/commands';
import { intentBits, partialsFor, privilegedIn, requiredIntentNames } from './services/intents';
import { KvStore } from './services/kv';
import { RateLimitedLogger, type LogMeta } from './services/logger';

export interface BotRuntimeHooks {
  log(entry: LogEntry): void;
  status(status: BotStatus, message?: string, botUser?: { id: string; username: string; avatarUrl: string | null; applicationId: string }): void;
  stats?(stats: Omit<BotStats, 'status' | 'memoryMb'>): void;
}

/** Thrown by start() for errors that must not be retried (invalid token, disallowed intents). */
export class FatalStartError extends Error {}

export interface TriggerEntry {
  flow: RuntimeFlow;
  node: FlowNode;
  data: Record<string, any>;
}

export interface DispatchInput {
  scope: Record<string, unknown>;
  discord: DiscordRefs;
  autoDefer?: AutoDeferOptions | false;
}

const MAX_CONCURRENT_RUNS = 250;

/** Parse the bot user ID out of a token without contacting Discord; null if the token is malformed. */
export function tokenUserId(token: string): string | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[\w-]+$/.test(p))) return null;
  try {
    const id = Buffer.from(parts[0], 'base64').toString('utf8');
    return /^\d{15,22}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function presenceData(p: BotPresence | undefined): any {
  const status = p?.status ?? 'online';
  const activities: any[] = [];
  if (p?.activityType && p.activityText) {
    const types: Record<string, number> = { Playing: 0, Streaming: 1, Listening: 2, Watching: 3, Custom: 4, Competing: 5 };
    const type = types[p.activityType] ?? 0;
    if (type === 4) activities.push({ name: 'Custom Status', state: p.activityText, type });
    else activities.push({ name: p.activityText, type, ...(type === 1 && p.streamUrl ? { url: p.streamUrl } : {}) });
  }
  return { status, activities };
}

export class BotRuntime implements CollectorHub {
  client: Client | null = null;
  kv: KvStore | null = null;
  flows: RuntimeFlow[] = [];
  presence: BotPresence;
  devGuildId: string | null;
  readonly limits: RunLimits;
  readonly logger: RateLimitedLogger;
  readonly services: EngineServices;
  private triggers = new Map<string, TriggerEntry[]>();
  commandRoutes = new Map<string, CommandRoute>();
  private intentNames: string[] = [];
  private stopController = new AbortController();
  private intervals: NodeJS.Timeout[] = [];
  private statsTimer: NodeJS.Timeout | null = null;
  private startedAt = Date.now();
  executions = 0;
  errors = 0;
  commandsRegistered = 0;
  private activeRuns = 0;
  private memoryHash = new Map<string, string>();
  private ready = false;
  private stopping = false;
  private componentWaiters = new Set<{ messageId: string; customIds: string[]; userId: string; resolve: (ix: any) => void }>();
  private modalWaiters = new Set<{ customId: string; userId: string; resolve: (ix: any) => void }>();
  private messageWaiters = new Set<{ channelId: string; userId: string; contains: string; resolve: (m: any) => void }>();

  constructor(
    readonly config: BotRuntimeConfig,
    readonly hooks: BotRuntimeHooks,
    opts: { limits?: Partial<RunLimits> } = {},
  ) {
    this.presence = config.presence;
    this.devGuildId = config.devGuildId;
    this.limits = { ...DEFAULT_LIMITS, ...(opts.limits ?? {}) };
    this.logger = new RateLimitedLogger((e) => hooks.log(e));
    this.services = {
      botId: config.botId,
      log: this.logger.log,
      limits: this.limits,
      kv: null,
      allowPrivateHttp: !!config.allowPrivateHttp,
      client: null,
      collectors: this,
      resolveFlow: (ref) => this.resolveFlow(ref),
      signal: this.stopController.signal,
    };
    this.setFlows(config.flows);
  }

  log(level: LogLevel, message: string, meta?: LogMeta) {
    this.logger.log(level, message, meta);
  }

  /* ───────────────────────── lifecycle ───────────────────────── */

  async start(): Promise<void> {
    this.hooks.status('starting');
    if (!tokenUserId(this.config.token ?? '')) {
      throw new FatalStartError('Invalid bot token format. Copy the token from the Discord Developer Portal → your application → Bot → Reset Token.');
    }
    try {
      this.kv = new KvStore(this.config.dbPath, this.config.botId);
      this.services.kv = this.kv;
    } catch (e) {
      this.log('error', `Could not open the bot database (${(e as Error).message}); database blocks will fail.`);
    }
    await this.connect();
    this.statsTimer = setInterval(() => this.emitStats(), 10_000);
    this.statsTimer.unref?.();
  }

  private createClient(): Client {
    this.intentNames = requiredIntentNames(this.flows);
    const client = new Client({
      intents: intentBits(this.intentNames),
      partials: partialsFor(this.intentNames),
      presence: presenceData(this.presence),
      allowedMentions: { parse: ['users', 'roles'], repliedUser: true },
    });
    this.client = client;
    this.services.client = client;
    attachEvents(this, client);
    return client;
  }

  /** Log in and wait for READY. Rejects with FatalStartError for config errors. */
  private connect(): Promise<void> {
    const client = this.createClient();
    this.log('info', `Connecting to Discord (intents: ${this.intentNames.join(', ')})…`);
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve();
      };
      const timer = setTimeout(() => done(new Error('Timed out connecting to Discord (60 s).')), 60_000);
      timer.unref?.();
      client.once(Events.ClientReady, () => done());
      client.on(Events.ShardDisconnect, (ev: any) => {
        const err = this.closeCodeError(ev?.code);
        if (!err) return;
        if (!settled) done(err);
        else this.onFatalAfterStart(err);
      });
      client.on(Events.Error, (e: Error) => {
        const err = this.classifyError(e);
        if (err instanceof FatalStartError) {
          if (!settled) done(err);
          else this.onFatalAfterStart(err);
        } else this.log('error', `Discord client error: ${e.message}`);
      });
      client.login(this.config.token).catch((e) => done(this.classifyError(e)));
    });
  }

  /** Unrecoverable errors after a successful start (set by the worker; FatalStartError = do not restart). */
  onFatal: ((err: Error) => void) | null = null;
  private onFatalAfterStart(err: FatalStartError) {
    if (this.stopping) return;
    this.log('error', err.message);
    this.onFatal?.(err);
  }

  private closeCodeError(code: number | undefined): FatalStartError | null {
    if (code === 4004) return new FatalStartError('Discord rejected the bot token (authentication failed). Reset the token in the Discord Developer Portal → Bot.');
    if (code === 4014) return this.intentsError();
    if (code === 4013) return new FatalStartError('Discord rejected the gateway intents (invalid intents).');
    return null;
  }

  private intentsError(): FatalStartError {
    const priv = privilegedIn(this.intentNames);
    const which = priv.length ? priv.join(', ') : 'the privileged intents this bot uses';
    return new FatalStartError(
      `Discord refused the connection: privileged intents are not enabled. Enable ${which} in the Discord Developer Portal → your application → Bot → Privileged Gateway Intents.`,
    );
  }

  classifyError(e: unknown): Error {
    const err = e as Error & { code?: string | number; status?: number; cause?: any };
    const msg = String(err?.message ?? e);
    if (err?.code === 'TokenInvalid' || err?.status === 401 || /invalid token|401: Unauthorized/i.test(msg)) {
      return new FatalStartError('Invalid bot token. Reset it in the Discord Developer Portal → your application → Bot → Reset Token, then save the new token.');
    }
    if (err?.code === 'DisallowedIntents' || /disallowed intents/i.test(msg)) return this.intentsError();
    const netCode = err?.code ?? err?.cause?.code;
    if (typeof netCode === 'string' && /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR)/.test(netCode)) {
      return new Error(`Could not reach Discord (${netCode}). Check the server's internet connection; will retry.`);
    }
    if (/fetch failed|network|socket|timed out|getaddrinfo/i.test(msg)) return new Error(`Could not reach Discord: ${msg}`);
    return err instanceof Error ? err : new Error(msg);
  }

  /** Called on ClientReady (each time the client becomes ready). */
  async onReady(): Promise<void> {
    const client = this.client!;
    this.ready = true;
    if (await this.reconnectIfIntentsChanged()) return; // flows changed while connecting
    const user = client.user!;
    this.log('info', `Logged in as ${user.tag ?? user.username} — in ${client.guilds.cache.size} server(s).`);
    await this.syncCommands().catch((e) => this.log('error', `Command registration failed: ${(e as Error).message}`));
    this.hooks.status('running', undefined, {
      id: user.id,
      username: user.username,
      avatarUrl: user.displayAvatarURL?.() ?? null,
      applicationId: client.application?.id ?? user.id,
    });
    this.emitStats();
    this.startIntervals(true);
    for (const t of this.triggersOf('trigger.ready')) void this.runEntry(t, { scope: {}, discord: {} });
  }

  async update(flows: RuntimeFlow[], presence: BotPresence, devGuildId: string | null): Promise<void> {
    this.setFlows(flows);
    this.devGuildId = devGuildId;
    const presenceChanged = JSON.stringify(presence) !== JSON.stringify(this.presence);
    this.presence = presence;
    this.log('info', `Flows reloaded (${this.flows.filter((f) => f.enabled).length} enabled).`);
    if (!this.ready) return; // still connecting: onReady applies intents/commands/intervals
    if (await this.reconnectIfIntentsChanged()) return;
    if (presenceChanged && this.client?.user) this.client.user.setPresence(presenceData(presence));
    this.startIntervals(false);
    await this.syncCommands().catch((e) => this.log('error', `Command registration failed: ${(e as Error).message}`));
  }

  /** Gateway intents are fixed per connection: reconnect when the flows need different ones. */
  private async reconnectIfIntentsChanged(): Promise<boolean> {
    const next = requiredIntentNames(this.flows).join(',');
    if (!this.client || next === this.intentNames.join(',')) return false;
    this.log('info', `Required gateway intents changed (${next}); reconnecting…`);
    this.clearIntervals();
    this.ready = false;
    const old = this.client;
    old.removeAllListeners();
    await old.destroy().catch(() => undefined);
    try {
      await this.connect();
    } catch (e) {
      if (e instanceof FatalStartError) this.onFatalAfterStart(e);
      else {
        this.log('error', `Reconnect failed: ${(e as Error).message}`);
        this.onFatal?.(e as Error); // non-fatal → worker exits 1 and the supervisor may restart it
      }
    }
    return true;
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.stopController.abort();
    this.clearIntervals();
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = null;
    for (const w of this.componentWaiters) w.resolve(null);
    for (const w of this.modalWaiters) w.resolve(null);
    for (const w of this.messageWaiters) w.resolve(null);
    this.componentWaiters.clear();
    this.modalWaiters.clear();
    this.messageWaiters.clear();
    if (this.client) {
      this.client.removeAllListeners();
      await this.client.destroy().catch(() => undefined);
    }
    this.kv?.close();
    this.logger.dispose();
  }

  /* ───────────────────────── flows & triggers ───────────────────────── */

  setFlows(flows: RuntimeFlow[]) {
    this.flows = Array.isArray(flows) ? flows : [];
    this.triggers.clear();
    for (const flow of this.flows) {
      if (!flow.enabled) continue;
      const node = triggerOf(flow);
      if (!node || node.disabled) continue;
      const entry: TriggerEntry = { flow, node, data: { ...defaultsOf(node.type), ...(node.data ?? {}) } };
      if (!this.triggers.has(node.type)) this.triggers.set(node.type, []);
      this.triggers.get(node.type)!.push(entry);
    }
    const built = buildCommands(this.flows);
    this.commandRoutes = built.routes;
    for (const w of built.warnings) this.log('warn', w);
  }

  triggersOf(type: string): TriggerEntry[] {
    return this.triggers.get(type) ?? [];
  }

  resolveFlow(ref: string): RuntimeFlow | undefined {
    const r = ref.trim();
    return this.flows.find((f) => f.id === r) ?? this.flows.find((f) => f.name.toLowerCase() === r.toLowerCase());
  }

  /** Start a run for a trigger entry. Never rejects; resolves when the run ends. */
  runEntry(entry: TriggerEntry, input: DispatchInput): Promise<void> {
    if (this.stopping) return Promise.resolve();
    if (this.activeRuns >= MAX_CONCURRENT_RUNS) {
      this.log('warn', `Too many flows running at once (${MAX_CONCURRENT_RUNS}); skipped "${entry.flow.name}".`, { flowId: entry.flow.id });
      return Promise.resolve();
    }
    this.executions++;
    this.activeRuns++;
    const usesModal = (entry.flow.graph.nodes ?? []).some((n) => n.type === 'action.show_modal' && !n.disabled);
    const run = new Run(this.services, {
      flowId: entry.flow.id,
      flowName: entry.flow.name,
      graph: entry.flow.graph,
      scope: input.scope,
      discord: input.discord,
      autoDefer: usesModal ? false : input.autoDefer,
      startNodeId: entry.node.id,
    });
    return run
      .execute()
      .then((res) => {
        if (!res.ok && res.error && !this.stopping) {
          this.errors++;
          this.log('error', `Flow "${entry.flow.name}" failed${res.error.label ? ` at "${res.error.label}"` : ''}: ${res.error.message}`, { flowId: entry.flow.id, nodeId: res.error.nodeId });
        }
      })
      .catch((e) => {
        this.errors++;
        this.log('error', `Flow "${entry.flow.name}" crashed: ${(e as Error).message}`, { flowId: entry.flow.id });
      })
      .finally(() => {
        this.activeRuns--;
      });
  }

  /* ───────────────────────── commands ───────────────────────── */

  async syncCommands(): Promise<void> {
    const client = this.client;
    if (!client?.application) return;
    const appId = client.application.id;
    const built = buildCommands(this.flows);
    const target = this.devGuildId ? `guild:${this.devGuildId}` : 'global';
    const hash = commandsHash(built.body, target);
    const metaKey = 'commands';
    let prev: { target: string; hash: string } | null = null;
    try {
      const raw = this.kv?.getMeta(metaKey) ?? this.memoryHash.get(metaKey) ?? null;
      prev = raw ? JSON.parse(raw) : null;
    } catch {
      prev = null;
    }
    if (prev && prev.hash === hash && prev.target === target) {
      this.commandsRegistered = built.body.length;
      this.log('debug', `Commands unchanged (${built.body.length}); skipping registration.`);
      return;
    }
    const route = this.devGuildId ? Routes.applicationGuildCommands(appId, this.devGuildId) : Routes.applicationCommands(appId);
    try {
      await client.rest.put(route, { body: built.body });
    } catch (e) {
      const err = e as Error & { code?: number };
      if (this.devGuildId && (err.code === 50001 || err.code === 10004)) {
        throw new Error(`Cannot register commands in the dev server ${this.devGuildId}: the bot is not in it or was invited without the applications.commands scope.`);
      }
      throw err;
    }
    // clean up the previous target when switching between global and a dev guild
    if (prev && prev.target !== target) {
      const old = prev.target.startsWith('guild:') ? Routes.applicationGuildCommands(appId, prev.target.slice(6)) : Routes.applicationCommands(appId);
      await client.rest.put(old, { body: [] }).catch(() => undefined);
    }
    const value = JSON.stringify({ target, hash });
    if (this.kv) this.kv.setMeta(metaKey, value);
    else this.memoryHash.set(metaKey, value);
    this.commandsRegistered = built.body.length;
    this.log('info', `Registered ${built.body.length} command(s) ${this.devGuildId ? `in dev server ${this.devGuildId} (instant)` : 'globally (may take up to an hour to appear)'}.`);
  }

  /* ───────────────────────── intervals ───────────────────────── */

  private clearIntervals() {
    for (const t of this.intervals) clearInterval(t);
    this.intervals = [];
  }

  private startIntervals(isStart: boolean) {
    this.clearIntervals();
    for (const entry of this.triggersOf('trigger.interval')) {
      const unit: Record<string, number> = { seconds: 1, minutes: 60, hours: 3600, days: 86400 };
      const seconds = Math.max(10, Number(entry.data.every ?? 1) * (unit[entry.data.unit] ?? 3600));
      if (!Number.isFinite(seconds)) continue;
      let count = 0;
      let running = false;
      const fire = () => {
        if (running) {
          this.log('debug', `Interval "${entry.flow.name}" skipped: previous run still in progress.`, { flowId: entry.flow.id });
          return;
        }
        running = true;
        count++;
        const client = this.client;
        const guild = entry.data.guild ? client?.guilds.cache.get(String(entry.data.guild)) : undefined;
        const channel = entry.data.channel ? client?.channels.cache.get(String(entry.data.channel)) : undefined;
        const input: DispatchInput = { scope: { ...baseScope({ guild: guild ?? (channel as any)?.guild, channel }), event: { runCount: count } }, discord: { guild: guild ?? (channel as any)?.guild, channel } };
        void this.runEntry(entry, input).finally(() => {
          running = false;
        });
      };
      const ms = Math.min(seconds * 1000, 2 ** 31 - 1);
      const t = setInterval(fire, ms);
      t.unref?.();
      this.intervals.push(t);
      if (isStart && entry.data.runOnStart) fire();
    }
  }

  /* ───────────────────────── collectors (CollectorHub) ───────────────────────── */

  private waiter<T>(set: Set<T & { resolve: (v: any) => void }>, data: T, timeoutMs: number, signal: AbortSignal): Promise<any> {
    return new Promise((resolve, reject) => {
      const entry = {
        ...data,
        resolve: (v: any) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', onAbort);
          set.delete(entry);
          resolve(v);
        },
      } as T & { resolve: (v: any) => void };
      const timer = setTimeout(() => entry.resolve(null), timeoutMs);
      const onAbort = () => {
        clearTimeout(timer);
        set.delete(entry);
        reject(new Error('Run cancelled'));
      };
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      set.add(entry);
    });
  }

  waitForComponent(opts: { messageId: string; customIds: string[]; userId: string; timeoutMs: number; signal: AbortSignal }) {
    return this.waiter(this.componentWaiters, { messageId: opts.messageId, customIds: opts.customIds, userId: opts.userId }, opts.timeoutMs, opts.signal);
  }

  waitForModal(opts: { customId: string; userId: string; timeoutMs: number; signal: AbortSignal }) {
    return this.waiter(this.modalWaiters, { customId: opts.customId, userId: opts.userId }, opts.timeoutMs, opts.signal);
  }

  waitForMessage(opts: { channelId: string; userId: string; contains: string; timeoutMs: number; signal: AbortSignal }) {
    return this.waiter(this.messageWaiters, { channelId: opts.channelId, userId: opts.userId, contains: opts.contains.toLowerCase() }, opts.timeoutMs, opts.signal);
  }

  /** Returns true when an in-flow collector consumed the component interaction. */
  handleComponent(ix: any): boolean {
    for (const w of this.componentWaiters) {
      if (ix.message?.id !== w.messageId) continue;
      if (w.customIds.length && !w.customIds.some((p) => String(ix.customId).startsWith(p))) continue;
      if (w.userId && ix.user?.id !== w.userId) {
        ix.reply({ content: 'These buttons are not for you.', flags: 64 }).catch(() => undefined);
        return true;
      }
      w.resolve(ix);
      return true;
    }
    return false;
  }

  handleModal(ix: any): boolean {
    for (const w of this.modalWaiters) {
      if (ix.customId !== w.customId) continue;
      if (w.userId && ix.user?.id !== w.userId) continue;
      w.resolve(ix);
      return true;
    }
    return false;
  }

  handleMessage(msg: any): void {
    if (!this.messageWaiters.size || msg.author?.bot) return;
    for (const w of [...this.messageWaiters]) {
      if (msg.channelId !== w.channelId) continue;
      if (w.userId && msg.author?.id !== w.userId) continue;
      if (w.contains && !String(msg.content ?? '').toLowerCase().includes(w.contains)) continue;
      w.resolve(msg);
    }
  }

  /* ───────────────────────── stats ───────────────────────── */

  stats(): Omit<BotStats, 'status' | 'memoryMb'> {
    const c = this.client;
    let users = 0;
    c?.guilds.cache.forEach((g) => (users += g.memberCount ?? 0));
    const ping = c?.ws.ping;
    return {
      uptimeMs: Date.now() - this.startedAt,
      guildCount: c?.guilds.cache.size ?? 0,
      userCount: users,
      pingMs: typeof ping === 'number' && ping >= 0 ? Math.round(ping) : null,
      executions: this.executions,
      errors: this.errors,
      commandsRegistered: this.commandsRegistered,
    };
  }

  private emitStats() {
    try {
      this.hooks.stats?.(this.stats());
    } catch {
      /* ignore */
    }
  }
}

function defaultsOf(type: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of getBlock(type)?.fields ?? []) if (f.default !== undefined) out[f.key] = f.default;
  return out;
}

