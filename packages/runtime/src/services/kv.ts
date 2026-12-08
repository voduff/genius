import Database from 'better-sqlite3';
import { KV_SCHEMA_SQL } from '@genius/shared';

export type KvScope = 'global' | 'guild' | 'user' | 'member' | 'channel' | string;

export interface KvRow {
  scopeId: string;
  key: string;
  value: unknown;
}

const META_SQL = `
CREATE TABLE IF NOT EXISTS bot_runtime_meta (
  bot_id TEXT NOT NULL,
  key    TEXT NOT NULL,
  value  TEXT NOT NULL,
  PRIMARY KEY (bot_id, key)
);`;

function decode(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function encode(value: unknown): string {
  return JSON.stringify(value === undefined ? null : value);
}

function prepare(db: Database.Database) {
  return {
    get: db.prepare('SELECT value FROM bot_kv WHERE bot_id = ? AND scope = ? AND scope_id = ? AND key = ?'),
    set: db.prepare(
      `INSERT INTO bot_kv (bot_id, scope, scope_id, key, value, updated_at) VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT (bot_id, scope, scope_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ),
    del: db.prepare('DELETE FROM bot_kv WHERE bot_id = ? AND scope = ? AND scope_id = ? AND key = ?'),
    keys: db.prepare(
      `SELECT key, value FROM bot_kv WHERE bot_id = ? AND scope = ? AND scope_id = ? AND substr(key, 1, length(?)) = ? ORDER BY key LIMIT ?`,
    ),
    metaGet: db.prepare('SELECT value FROM bot_runtime_meta WHERE bot_id = ? AND key = ?'),
    metaSet: db.prepare('INSERT INTO bot_runtime_meta (bot_id, key, value) VALUES (?, ?, ?) ON CONFLICT (bot_id, key) DO UPDATE SET value = excluded.value'),
  };
}

/** Per-bot persistent key/value store on the shared SQLite file (`bot_kv`). Values are JSON-encoded. */
export class KvStore {
  readonly db: Database.Database;
  private stmts: ReturnType<typeof prepare>;

  constructor(
    dbPath: string,
    readonly botId: string,
  ) {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('busy_timeout = 5000');
    this.db.exec(KV_SCHEMA_SQL);
    this.db.exec(META_SQL);
    this.stmts = prepare(this.db);
  }

  get(scope: KvScope, scopeId: string, key: string): { found: boolean; value: unknown } {
    const row = this.stmts.get.get(this.botId, scope, scopeId, key) as { value: string } | undefined;
    return row ? { found: true, value: decode(row.value) } : { found: false, value: undefined };
  }

  set(scope: KvScope, scopeId: string, key: string, value: unknown): void {
    this.stmts.set.run(this.botId, scope, scopeId, key, encode(value));
  }

  delete(scope: KvScope, scopeId: string, key: string): boolean {
    return this.stmts.del.run(this.botId, scope, scopeId, key).changes > 0;
  }

  has(scope: KvScope, scopeId: string, key: string): boolean {
    return this.get(scope, scopeId, key).found;
  }

  /** Atomic read-modify-write. */
  update<T>(scope: KvScope, scopeId: string, key: string, fn: (current: unknown, found: boolean) => T): T {
    const tx = this.db.transaction(() => {
      const cur = this.get(scope, scopeId, key);
      const next = fn(cur.value, cur.found);
      this.set(scope, scopeId, key, next);
      return next;
    });
    return tx.immediate();
  }

  increment(scope: KvScope, scopeId: string, key: string, amount: number, min?: number): number {
    return this.update(scope, scopeId, key, (cur) => {
      const base = typeof cur === 'number' ? cur : Number(cur ?? 0) || 0;
      const next = base + amount;
      if (min !== undefined && next < min) throw new Error(`Value would drop below ${min} (current ${base}).`);
      return next;
    });
  }

  listKeys(scope: KvScope, scopeId: string, prefix = '', limit = 100): KvRow[] {
    const rows = this.stmts.keys.all(this.botId, scope, scopeId, prefix, prefix, limit) as { key: string; value: string }[];
    return rows.map((r) => ({ scopeId, key: r.key, value: decode(r.value) }));
  }

  /** Numeric entries of `key` across a scope, optionally restricted to scope ids starting with `idPrefix`. */
  leaderboard(scope: KvScope, key: string, opts: { idPrefix?: string; limit?: number; order?: 'asc' | 'desc' } = {}): KvRow[] {
    const order = opts.order === 'asc' ? 'ASC' : 'DESC';
    const prefix = opts.idPrefix ?? '';
    const rows = this.db
      .prepare(
        `SELECT scope_id, value FROM bot_kv
         WHERE bot_id = ? AND scope = ? AND key = ? AND substr(scope_id, 1, length(?)) = ?
           AND json_valid(value) AND json_type(value) IN ('integer', 'real')
         ORDER BY CAST(value AS REAL) ${order}, updated_at ASC LIMIT ?`,
      )
      .all(this.botId, scope, key, prefix, prefix, Math.max(1, Math.min(1000, opts.limit ?? 10))) as { scope_id: string; value: string }[];
    return rows.map((r) => ({ scopeId: r.scope_id, key, value: decode(r.value) }));
  }

  /** 1-based rank of a scope id for a numeric key (0 when it has no numeric value). */
  rank(scope: KvScope, key: string, scopeId: string, opts: { idPrefix?: string; order?: 'asc' | 'desc' } = {}): { rank: number; value: number | null; total: number } {
    const prefix = opts.idPrefix ?? '';
    const base = `FROM bot_kv WHERE bot_id = ? AND scope = ? AND key = ? AND substr(scope_id, 1, length(?)) = ? AND json_valid(value) AND json_type(value) IN ('integer', 'real')`;
    const total = (this.db.prepare(`SELECT COUNT(*) AS n ${base}`).get(this.botId, scope, key, prefix, prefix) as { n: number }).n;
    const own = this.get(scope, scopeId, key);
    if (!own.found || typeof own.value !== 'number') return { rank: 0, value: null, total };
    const cmp = opts.order === 'asc' ? '<' : '>';
    const better = (this.db.prepare(`SELECT COUNT(*) AS n ${base} AND CAST(value AS REAL) ${cmp} ?`).get(this.botId, scope, key, prefix, prefix, own.value) as { n: number }).n;
    return { rank: better + 1, value: own.value, total };
  }

  getMeta(key: string): string | null {
    const row = this.stmts.metaGet.get(this.botId, key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.stmts.metaSet.run(this.botId, key, value);
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* ignore */
    }
  }
}
