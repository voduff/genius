import Database from 'better-sqlite3';
import { KV_SCHEMA_SQL } from '@genius/shared';

export type DB = Database.Database;

/**
 * Versioned migrations. Append only — never edit a shipped migration.
 * Tracked with PRAGMA user_version.
 */
const MIGRATIONS: string[] = [
  /* 1: initial schema */ `
  CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT,
    avatar_url    TEXT,
    is_system     INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );

  CREATE TABLE bots (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    token_enc        TEXT,
    application_id   TEXT,
    discord_username TEXT,
    avatar_url       TEXT,
    status           TEXT NOT NULL DEFAULT 'stopped',
    status_message   TEXT,
    presence         TEXT NOT NULL,
    auto_restart     INTEGER NOT NULL DEFAULT 1,
    auto_start       INTEGER NOT NULL DEFAULT 0,
    dev_guild_id     TEXT,
    started_at       TEXT,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
  );
  CREATE INDEX bots_user ON bots (user_id);

  CREATE TABLE marketplace_items (
    id             TEXT PRIMARY KEY,
    author_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_flow_id TEXT,
    name           TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    readme         TEXT NOT NULL DEFAULT '',
    tags           TEXT NOT NULL DEFAULT '[]',
    kind           TEXT NOT NULL,
    trigger_type   TEXT,
    block_types    TEXT NOT NULL DEFAULT '[]',
    node_count     INTEGER NOT NULL DEFAULT 0,
    graph          TEXT NOT NULL,
    version        INTEGER NOT NULL DEFAULT 1,
    installs       INTEGER NOT NULL DEFAULT 0,
    likes          INTEGER NOT NULL DEFAULT 0,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );
  CREATE INDEX marketplace_author ON marketplace_items (author_id);

  CREATE TABLE marketplace_likes (
    item_id    TEXT NOT NULL REFERENCES marketplace_items(id) ON DELETE CASCADE,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (item_id, user_id)
  );
  CREATE INDEX marketplace_likes_user ON marketplace_likes (user_id);

  CREATE TABLE flows (
    id                  TEXT PRIMARY KEY,
    bot_id              TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    description         TEXT NOT NULL DEFAULT '',
    enabled             INTEGER NOT NULL DEFAULT 1,
    graph               TEXT NOT NULL,
    trigger_type        TEXT,
    kind                TEXT NOT NULL DEFAULT 'event',
    node_count          INTEGER NOT NULL DEFAULT 0,
    marketplace_item_id TEXT REFERENCES marketplace_items(id) ON DELETE SET NULL,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
  );
  CREATE INDEX flows_bot ON flows (bot_id);

  CREATE TABLE bot_logs (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id  TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    ts      INTEGER NOT NULL,
    level   TEXT NOT NULL,
    message TEXT NOT NULL,
    flow_id TEXT,
    node_id TEXT
  );
  CREATE INDEX bot_logs_bot ON bot_logs (bot_id, id);

  CREATE TABLE bot_metrics (
    bot_id     TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    hour       INTEGER NOT NULL, -- epoch hours
    executions INTEGER NOT NULL DEFAULT 0,
    errors     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (bot_id, hour)
  );
  ` + KV_SCHEMA_SQL,
];

export function migrate(db: DB): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  // The worker also runs this idempotently; keep it here so the table exists even on old DBs.
  db.exec(KV_SCHEMA_SQL);
}

export function openDb(file: string): DB {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
  migrate(db);
  return db;
}

export const nowIso = () => new Date().toISOString();

export function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (text == null) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}
