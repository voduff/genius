import { fork, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { BotPresence, BotRuntimeConfig, BotStats, BotStatus, BotStatusEvent, LogEntry, ParentToWorker, WorkerToParent } from '@genius/shared';
import { WORKER_EXIT_FATAL } from '@genius/shared';
import type { DB } from '../db';
import { nowIso, parseJson } from '../db';
import type { SecretBox } from '../crypto';
import { badRequest, notFound } from '../errors';
import { DEFAULT_PRESENCE, getBotRow, type BotRow } from '../services/bots';
import { runtimeFlows } from '../services/flows';
import { LogStore, sanitizeEntry } from './logs';
import { processMemoryMb } from './memory';

export interface SupervisorOptions {
  workerEntry: string;
  dbPath: string;
  allowPrivateHttp: boolean;
  /** First auto-restart delay; doubles per consecutive crash. */
  backoffBaseMs: number;
  backoffMaxMs: number;
  /** A worker that ran this long before crashing resets the backoff. */
  stableResetMs: number;
  /** Grace period after `stop` before SIGKILL. */
  stopTimeoutMs: number;
  /** Coalesce rapid flow saves into one hot-reload `update`. */
  updateDebounceMs: number;
  logFlushMs: number;
  /** Max log rows kept per bot. */
  logCap: number;
  pruneIntervalMs: number;
}

export const DEFAULT_SUPERVISOR_OPTIONS = {
  backoffBaseMs: 1_000,
  backoffMaxMs: 60_000,
  stableResetMs: 5 * 60_000,
  stopTimeoutMs: 5_000,
  updateDebounceMs: 250,
  logFlushMs: 250,
  logCap: 5_000,
  pruneIntervalMs: 10 * 60_000,
} satisfies Partial<SupervisorOptions>;

export type BotEvent =
  | { event: 'log'; data: LogEntry }
  | { event: 'status'; data: BotStatusEvent }
  | { event: 'stats'; data: BotStats };

export type BotEventListener = (e: BotEvent) => void;

type WorkerStats = Extract<WorkerToParent, { type: 'stats' }>['stats'];

interface WorkerHandle {
  botId: string;
  child: ChildProcess;
  stopping: boolean;
  done: boolean;
  forkedAt: number;
  runningSince: number | null;
  lastStats: WorkerStats | null;
  lastExecutions: number;
  lastErrors: number;
  lastErrorMessage: string | null;
  killTimer: NodeJS.Timeout | null;
  exited: Promise<void>;
  resolveExited: () => void;
}

interface BotState {
  status: BotStatus;
  statusMessage: string | null;
  /** Consecutive crash count (drives backoff). */
  attempts: number;
  restartTimer: NodeJS.Timeout | null;
  updateTimer: NodeJS.Timeout | null;
  /** start() was requested while a stop was in flight. */
  pendingStart: boolean;
}

function fmtDelay(ms: number): string {
  return ms >= 1000 ? `${Math.round(ms / 1000)}s` : `${ms}ms`;
}

/**
 * Bot hosting supervisor: one forked worker process per running bot.
 * Owns bot status (memory + `bots` table), streams worker logs/stats to SQLite and SSE listeners,
 * hot-reloads flows, and restarts crashed workers with exponential backoff.
 */
export class Supervisor {
  readonly opts: SupervisorOptions;
  readonly logs: LogStore;
  private workers = new Map<string, WorkerHandle>();
  private states = new Map<string, BotState>();
  private listeners = new Map<string, Set<BotEventListener>>();
  private pruneTimer: NodeJS.Timeout | null = null;
  private shuttingDown = false;
  private metricStmt;

  constructor(
    private db: DB,
    private box: SecretBox,
    opts: Partial<SupervisorOptions> & Pick<SupervisorOptions, 'workerEntry' | 'dbPath' | 'allowPrivateHttp'>,
  ) {
    this.opts = { ...DEFAULT_SUPERVISOR_OPTIONS, ...opts };
    this.logs = new LogStore(db, this.opts.logFlushMs, this.opts.logCap);
    this.metricStmt = db.prepare(
      `INSERT INTO bot_metrics (bot_id, hour, executions, errors)
       SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM bots WHERE id = ?)
       ON CONFLICT (bot_id, hour) DO UPDATE SET executions = executions + excluded.executions, errors = errors + excluded.errors`,
    );
  }

  /* ───────────── lifecycle ───────────── */

  /** Reset stale statuses (from a previous process), then start autoStart bots. */
  boot(): void {
    const stale = this.db.prepare(`SELECT id FROM bots WHERE status != 'stopped' OR started_at IS NOT NULL`).all() as { id: string }[];
    const reset = this.db.prepare(`UPDATE bots SET status = 'stopped', status_message = NULL, started_at = NULL WHERE id = ?`);
    for (const { id } of stale) {
      if (this.workers.has(id)) continue; // owned by this process
      reset.run(id);
      this.states.delete(id);
    }
    this.logs.prune();
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    this.pruneTimer = setInterval(() => this.logs.prune(), this.opts.pruneIntervalMs);
    this.pruneTimer.unref?.();
    const rows = this.db.prepare('SELECT id FROM bots WHERE auto_start = 1 AND token_enc IS NOT NULL').all() as { id: string }[];
    for (const { id } of rows) {
      try {
        this.start(id);
      } catch (err) {
        console.error(`[genius] failed to auto-start bot ${id}:`, (err as Error).message);
      }
    }
  }

  /** Stop every worker (graceful, then SIGKILL after the timeout). */
  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    for (const st of this.states.values()) {
      if (st.restartTimer) clearTimeout(st.restartTimer);
      if (st.updateTimer) clearTimeout(st.updateTimer);
      st.restartTimer = st.updateTimer = null;
      st.pendingStart = false;
    }
    await Promise.all([...this.workers.keys()].map((id) => this.stop(id)));
    this.logs.flush();
  }

  /* ───────────── public API ───────────── */

  isAlive(botId: string): boolean {
    const h = this.workers.get(botId);
    return !!h && !h.stopping;
  }

  /** Start a bot's worker. Throws 400 if it has no token. No-op if already running. */
  start(botId: string, opts: { manual?: boolean } = {}): void {
    if (this.shuttingDown) return;
    const row = getBotRow(this.db, botId);
    if (!row) throw notFound('Bot');
    if (!row.token_enc) throw badRequest('Add a bot token before starting this bot.', { token: 'A bot token is required to start' });
    const st = this.state(botId);
    if (opts.manual) st.attempts = 0;
    if (st.restartTimer) {
      clearTimeout(st.restartTimer);
      st.restartTimer = null;
    }
    const existing = this.workers.get(botId);
    if (existing) {
      if (existing.stopping) {
        st.pendingStart = true;
        this.setStatus(botId, 'starting', null);
      }
      return;
    }
    this.spawn(row);
  }

  /** Stop a bot's worker and wait for it to exit. */
  async stop(botId: string): Promise<void> {
    const st = this.state(botId);
    st.pendingStart = false;
    if (st.restartTimer) {
      clearTimeout(st.restartTimer);
      st.restartTimer = null;
    }
    if (st.updateTimer) {
      clearTimeout(st.updateTimer);
      st.updateTimer = null;
    }
    const h = this.workers.get(botId);
    if (!h) {
      if (st.status !== 'stopped') this.setStatus(botId, 'stopped', null);
      return;
    }
    if (!h.stopping) {
      h.stopping = true;
      this.log(botId, 'info', 'Stopping bot…');
      if (!this.send(h, { type: 'stop' })) h.child.kill('SIGTERM');
      h.killTimer = setTimeout(() => {
        if (!h.done) {
          this.log(botId, 'warn', `Bot did not stop within ${fmtDelay(this.opts.stopTimeoutMs)}; killing the process.`);
          h.child.kill('SIGKILL');
        }
      }, this.opts.stopTimeoutMs);
    }
    await h.exited;
  }

  async restart(botId: string): Promise<void> {
    await this.stop(botId);
    this.start(botId, { manual: true });
  }

  /** Called when flows / presence / devGuildId change: hot-reloads a running worker (debounced). */
  notifyChanged(botId: string): void {
    const h = this.workers.get(botId);
    if (!h || h.stopping) return;
    const st = this.state(botId);
    if (st.updateTimer) clearTimeout(st.updateTimer);
    st.updateTimer = setTimeout(() => {
      st.updateTimer = null;
      this.sendUpdate(botId);
    }, this.opts.updateDebounceMs);
  }

  /** Drop all in-memory state of a deleted bot (call after stop()). */
  forget(botId: string): void {
    const st = this.states.get(botId);
    if (st?.restartTimer) clearTimeout(st.restartTimer);
    if (st?.updateTimer) clearTimeout(st.updateTimer);
    this.states.delete(botId);
    this.logs.flush();
  }

  getStatus(botId: string): BotStatusEvent | null {
    const st = this.states.get(botId);
    return st ? { status: st.status, statusMessage: st.statusMessage } : null;
  }

  getStats(botId: string): BotStats {
    const h = this.workers.get(botId);
    const st = this.states.get(botId);
    const status: BotStatus = st?.status ?? (getBotRow(this.db, botId)?.status as BotStatus) ?? 'stopped';
    const memoryMb = h && !h.done ? processMemoryMb(h.child.pid) : null;
    if (h && h.lastStats) return { ...h.lastStats, status, memoryMb };
    return {
      status,
      uptimeMs: h?.runningSince ? Date.now() - h.runningSince : 0,
      guildCount: 0,
      userCount: 0,
      pingMs: null,
      executions: 0,
      errors: 0,
      memoryMb,
      commandsRegistered: 0,
    };
  }

  subscribe(botId: string, fn: BotEventListener): () => void {
    let set = this.listeners.get(botId);
    if (!set) this.listeners.set(botId, (set = new Set()));
    set.add(fn);
    return () => {
      set!.delete(fn);
      if (!set!.size) this.listeners.delete(botId);
    };
  }

  /** Append a log line for a bot (persisted + broadcast). */
  log(botId: string, level: LogEntry['level'], message: string, extra: Partial<LogEntry> = {}): void {
    this.pushLog(botId, { ts: Date.now(), level, message, ...extra });
  }

  /* ───────────── internals ───────────── */

  private state(botId: string): BotState {
    let st = this.states.get(botId);
    if (!st) {
      const row = getBotRow(this.db, botId);
      st = {
        status: (row?.status as BotStatus) ?? 'stopped',
        statusMessage: row?.status_message ?? null,
        attempts: 0,
        restartTimer: null,
        updateTimer: null,
        pendingStart: false,
      };
      this.states.set(botId, st);
    }
    return st;
  }

  private emit(botId: string, e: BotEvent): void {
    const set = this.listeners.get(botId);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(e);
      } catch {
        /* a broken listener must not affect others */
      }
    }
  }

  private pushLog(botId: string, entry: LogEntry): void {
    this.logs.push(botId, entry);
    this.emit(botId, { event: 'log', data: entry });
  }

  private setStatus(botId: string, status: BotStatus, message: string | null): void {
    const st = this.state(botId);
    const changed = st.status !== status || st.statusMessage !== message;
    st.status = status;
    st.statusMessage = message;
    const now = nowIso();
    if (status === 'running') {
      this.db.prepare('UPDATE bots SET status = ?, status_message = ?, started_at = COALESCE(started_at, ?) WHERE id = ?').run(status, message, now, botId);
    } else if (status === 'starting') {
      this.db.prepare('UPDATE bots SET status = ?, status_message = ? WHERE id = ?').run(status, message, botId);
    } else {
      this.db.prepare('UPDATE bots SET status = ?, status_message = ?, started_at = NULL WHERE id = ?').run(status, message, botId);
    }
    if (changed) {
      this.emit(botId, { event: 'status', data: { status, statusMessage: message } });
      this.emit(botId, { event: 'stats', data: this.getStats(botId) });
    }
  }

  private send(h: WorkerHandle, msg: ParentToWorker): boolean {
    if (!h.child.connected) return false;
    try {
      h.child.send(msg);
      return true;
    } catch {
      return false;
    }
  }

  private sendUpdate(botId: string): void {
    const h = this.workers.get(botId);
    const row = getBotRow(this.db, botId);
    if (!h || h.stopping || !row) return;
    this.send(h, { type: 'update', flows: runtimeFlows(this.db, botId), presence: this.presenceOf(row), devGuildId: row.dev_guild_id });
  }

  private presenceOf(row: BotRow): BotPresence {
    return { ...DEFAULT_PRESENCE, ...parseJson<Partial<BotPresence>>(row.presence, {}) };
  }

  private spawn(row: BotRow): void {
    const botId = row.id;
    let token: string;
    try {
      token = this.box.decrypt(row.token_enc!);
    } catch {
      this.setStatus(botId, 'error', 'Could not decrypt the bot token (was GENIUS_SECRET changed?). Set the token again.');
      return;
    }
    const config: BotRuntimeConfig = {
      botId,
      token,
      presence: this.presenceOf(row),
      flows: runtimeFlows(this.db, botId),
      devGuildId: row.dev_guild_id,
      dbPath: this.opts.dbPath,
      allowPrivateHttp: this.opts.allowPrivateHttp,
    };

    // Workers never need the master secret.
    const env = { ...process.env };
    delete env.GENIUS_SECRET;

    this.setStatus(botId, 'starting', null);
    this.log(botId, 'info', 'Starting bot process…');

    let child: ChildProcess;
    try {
      child = fork(this.opts.workerEntry, [], {
        execArgv: ['--import', 'tsx'],
        serialization: 'json',
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        env,
      });
    } catch (err) {
      this.setStatus(botId, 'error', `Failed to start bot process: ${(err as Error).message}`);
      return;
    }

    let resolveExited!: () => void;
    const exited = new Promise<void>((r) => (resolveExited = r));
    const h: WorkerHandle = {
      botId,
      child,
      stopping: false,
      done: false,
      forkedAt: Date.now(),
      runningSince: null,
      lastStats: null,
      lastExecutions: 0,
      lastErrors: 0,
      lastErrorMessage: null,
      killTimer: null,
      exited,
      resolveExited,
    };
    this.workers.set(botId, h);

    child.on('message', (msg) => this.onMessage(h, msg as WorkerToParent));
    child.on('error', (err) => {
      h.lastErrorMessage = err.message;
      this.log(botId, 'error', `Bot process error: ${err.message}`);
      if (child.pid === undefined) this.onExit(h, null, null);
    });
    child.on('exit', (code, signal) => this.onExit(h, code, signal));

    const pipe = (stream: NodeJS.ReadableStream | null, isErr: boolean) => {
      if (!stream) return;
      createInterface({ input: stream }).on('line', (line) => {
        if (!line.trim()) return;
        const level = !isErr ? 'debug' : /warn/i.test(line) ? 'warn' : 'error';
        this.log(botId, level, line);
      });
    };
    pipe(child.stdout, false);
    pipe(child.stderr, true);

    this.send(h, { type: 'start', config });
  }

  private onMessage(h: WorkerHandle, msg: WorkerToParent): void {
    if (this.workers.get(h.botId) !== h || !msg || typeof msg !== 'object') return;
    const botId = h.botId;
    switch (msg.type) {
      case 'status': {
        if (msg.botUser) {
          this.db
            .prepare('UPDATE bots SET application_id = COALESCE(?, application_id), discord_username = ?, avatar_url = ? WHERE id = ?')
            .run(msg.botUser.applicationId || null, msg.botUser.username, msg.botUser.avatarUrl, botId);
        }
        if (msg.status === 'running') {
          h.runningSince ??= Date.now();
          this.setStatus(botId, 'running', null);
        } else if (msg.status === 'error') {
          h.lastErrorMessage = msg.message ?? 'Unknown error';
          this.setStatus(botId, 'error', h.lastErrorMessage);
        } else if (msg.status === 'starting') {
          if (!h.stopping) this.setStatus(botId, 'starting', msg.message ?? null);
        } else if (msg.status === 'stopped') {
          // final status is applied on exit
        }
        break;
      }
      case 'log':
        this.pushLog(botId, sanitizeEntry(msg.entry));
        break;
      case 'stats': {
        const s = msg.stats;
        if (!s || typeof s !== 'object') return;
        const exec = Number(s.executions) || 0;
        const errs = Number(s.errors) || 0;
        const dExec = exec >= h.lastExecutions ? exec - h.lastExecutions : exec;
        const dErr = errs >= h.lastErrors ? errs - h.lastErrors : errs;
        h.lastExecutions = exec;
        h.lastErrors = errs;
        if (dExec > 0 || dErr > 0) {
          try {
            this.metricStmt.run(botId, Math.floor(Date.now() / 3_600_000), dExec, dErr, botId);
          } catch {
            /* ignore metrics write failures */
          }
        }
        h.lastStats = {
          uptimeMs: Number(s.uptimeMs) || 0,
          guildCount: Number(s.guildCount) || 0,
          userCount: Number(s.userCount) || 0,
          pingMs: typeof s.pingMs === 'number' ? s.pingMs : null,
          executions: exec,
          errors: errs,
          commandsRegistered: Number(s.commandsRegistered) || 0,
        };
        this.emit(botId, { event: 'stats', data: this.getStats(botId) });
        break;
      }
    }
  }

  private onExit(h: WorkerHandle, code: number | null, signal: NodeJS.Signals | null): void {
    if (h.done) return;
    h.done = true;
    if (h.killTimer) clearTimeout(h.killTimer);
    const botId = h.botId;
    if (this.workers.get(botId) === h) this.workers.delete(botId);
    const st = this.state(botId);
    const botExists = !!getBotRow(this.db, botId);

    if (!botExists) {
      // deleted while running
    } else if (h.stopping || code === 0) {
      this.setStatus(botId, 'stopped', null);
      this.log(botId, 'info', 'Bot stopped.');
    } else if (code === WORKER_EXIT_FATAL) {
      st.attempts = 0;
      const msg = h.lastErrorMessage ?? 'The bot could not start because of a configuration error.';
      this.setStatus(botId, 'error', msg);
      this.log(botId, 'error', `Bot exited with a fatal error: ${msg} Not restarting — fix the problem and start it again.`);
    } else {
      const reason = signal ? `killed by ${signal}` : `exit code ${code}`;
      const base = h.lastErrorMessage ? `${h.lastErrorMessage} (${reason})` : `Bot process crashed (${reason})`;
      const row = getBotRow(this.db, botId);
      if (row?.auto_restart && row.token_enc && !this.shuttingDown) {
        if (h.runningSince && Date.now() - h.runningSince >= this.opts.stableResetMs) st.attempts = 0;
        const delay = Math.min(this.opts.backoffBaseMs * 2 ** st.attempts, this.opts.backoffMaxMs);
        st.attempts++;
        this.setStatus(botId, 'error', `${base} — restarting in ${fmtDelay(delay)}`);
        this.log(botId, 'error', `${base}. Restarting in ${fmtDelay(delay)} (attempt ${st.attempts}).`);
        st.restartTimer = setTimeout(() => {
          st.restartTimer = null;
          try {
            this.start(botId);
          } catch (err) {
            this.setStatus(botId, 'error', (err as Error).message);
          }
        }, delay);
      } else {
        this.setStatus(botId, 'error', base);
        this.log(botId, 'error', `${base}.`);
      }
    }

    if (st.pendingStart && botExists && !this.shuttingDown) {
      st.pendingStart = false;
      try {
        this.start(botId);
      } catch (err) {
        this.setStatus(botId, 'error', (err as Error).message);
      }
    }
    h.resolveExited();
  }
}
