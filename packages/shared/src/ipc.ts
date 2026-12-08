/**
 * IPC protocol between the hosting supervisor (apps/server) and a bot worker process
 * (packages/runtime/src/worker.ts), over Node's child_process.fork channel (process.send).
 *
 * Lifecycle:
 *   server forks worker → sends {type:'start'} → worker logs in, registers commands,
 *   emits status 'starting' then 'running' (or 'error'). Server may send 'update' at any time
 *   to hot-swap flows/presence without reconnecting. 'stop' → worker destroys the client,
 *   emits status 'stopped' and exits(0). A non-zero exit = crash (supervisor may auto-restart).
 */

import type { BotPresence, BotStats, BotStatus, LogEntry } from './api';
import type { FlowGraph } from './graph';

export interface RuntimeFlow {
  id: string;
  name: string;
  enabled: boolean;
  graph: FlowGraph;
}

export interface BotRuntimeConfig {
  botId: string;
  token: string;
  presence: BotPresence;
  flows: RuntimeFlow[];
  /** Register slash commands to this guild (instant) instead of globally. */
  devGuildId: string | null;
  /** Absolute path to the SQLite database file holding the `bot_kv` table (see KV_SCHEMA_SQL). */
  dbPath: string;
  /** Allow HTTP blocks to reach private/loopback addresses (default false). */
  allowPrivateHttp: boolean;
}

export type ParentToWorker =
  | { type: 'start'; config: BotRuntimeConfig }
  | { type: 'update'; flows: RuntimeFlow[]; presence: BotPresence; devGuildId: string | null }
  | { type: 'stop' };

export type WorkerToParent =
  | { type: 'status'; status: BotStatus; message?: string; botUser?: { id: string; username: string; avatarUrl: string | null; applicationId: string } }
  | { type: 'log'; entry: LogEntry }
  | { type: 'stats'; stats: Omit<BotStats, 'status' | 'memoryMb'> };

/**
 * Per-bot persistent key/value store. Created by the server's migrations; the worker opens the
 * same SQLite file (WAL mode) and runs this idempotently too. `value` is JSON text.
 */
export const KV_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS bot_kv (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id     TEXT NOT NULL,
  scope      TEXT NOT NULL,
  scope_id   TEXT NOT NULL DEFAULT '',
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (bot_id, scope, scope_id, key)
);
CREATE INDEX IF NOT EXISTS bot_kv_lookup ON bot_kv (bot_id, scope, scope_id);
`;

/** Worker exit code for unrecoverable config errors (invalid token, disallowed intents): do NOT auto-restart. */
export const WORKER_EXIT_FATAL = 78;
