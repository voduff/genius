import type { LogEntry, LogLevel } from '@genius/shared';
import type { DB } from '../db';

export const LOG_LEVELS: LogLevel[] = ['debug', 'info', 'warn', 'error'];
const MAX_MESSAGE = 4000;

export interface LogRow {
  id: number;
  bot_id: string;
  ts: number;
  level: LogLevel;
  message: string;
  flow_id: string | null;
  node_id: string | null;
}

export function toLogEntry(r: LogRow): LogEntry {
  const e: LogEntry = { id: r.id, ts: r.ts, level: r.level, message: r.message };
  if (r.flow_id) e.flowId = r.flow_id;
  if (r.node_id) e.nodeId = r.node_id;
  return e;
}

/** Coerce an untrusted worker log entry into a safe LogEntry. */
export function sanitizeEntry(raw: unknown): LogEntry {
  const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const level = LOG_LEVELS.includes(e.level as LogLevel) ? (e.level as LogLevel) : 'info';
  let message = typeof e.message === 'string' ? e.message : JSON.stringify(e.message ?? '');
  if (message.length > MAX_MESSAGE) message = message.slice(0, MAX_MESSAGE) + '…';
  const out: LogEntry = { ts: typeof e.ts === 'number' && Number.isFinite(e.ts) ? e.ts : Date.now(), level, message };
  if (typeof e.flowId === 'string' && e.flowId) out.flowId = e.flowId.slice(0, 100);
  if (typeof e.nodeId === 'string' && e.nodeId) out.nodeId = e.nodeId.slice(0, 100);
  return out;
}

/**
 * Buffered log writer: entries are queued and written in one transaction every `flushMs`
 * (or when the buffer gets large). Rows for deleted bots are silently skipped.
 */
export class LogStore {
  private buffer: { botId: string; entry: LogEntry }[] = [];
  private timer: NodeJS.Timeout | null = null;
  private insert;
  private insertMany;

  constructor(
    private db: DB,
    private flushMs: number,
    private cap: number,
  ) {
    this.insert = db.prepare(
      `INSERT INTO bot_logs (bot_id, ts, level, message, flow_id, node_id)
       SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM bots WHERE id = ?)`,
    );
    this.insertMany = db.transaction((items: { botId: string; entry: LogEntry }[]) => {
      for (const { botId, entry: e } of items) this.insert.run(botId, e.ts, e.level, e.message, e.flowId ?? null, e.nodeId ?? null, botId);
    });
  }

  push(botId: string, entry: LogEntry): void {
    this.buffer.push({ botId, entry });
    if (this.buffer.length >= 500) this.flush();
    else if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.flushMs);
      this.timer.unref?.();
    }
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.buffer.length) return;
    const items = this.buffer;
    this.buffer = [];
    try {
      this.insertMany(items);
    } catch (err) {
      console.error('[genius] failed to write bot logs:', (err as Error).message);
    }
  }

  list(botId: string, limit: number, level?: LogLevel): LogEntry[] {
    this.flush();
    let rows: LogRow[];
    if (level) {
      // "level" = minimum severity
      const allowed = LOG_LEVELS.slice(LOG_LEVELS.indexOf(level));
      rows = this.db
        .prepare(
          `SELECT * FROM bot_logs WHERE bot_id = ? AND level IN (${allowed.map(() => '?').join(',')}) ORDER BY id DESC LIMIT ?`,
        )
        .all(botId, ...allowed, limit) as LogRow[];
    } else {
      rows = this.db.prepare('SELECT * FROM bot_logs WHERE bot_id = ? ORDER BY id DESC LIMIT ?').all(botId, limit) as LogRow[];
    }
    return rows.reverse().map(toLogEntry);
  }

  clear(botId: string): void {
    this.flush();
    this.buffer = this.buffer.filter((b) => b.botId !== botId);
    this.db.prepare('DELETE FROM bot_logs WHERE bot_id = ?').run(botId);
  }

  /** Keep only the newest `cap` rows per bot. */
  prune(): void {
    this.flush();
    const bots = this.db.prepare('SELECT bot_id FROM bot_logs GROUP BY bot_id HAVING COUNT(*) > ?').all(this.cap) as { bot_id: string }[];
    const del = this.db.prepare(
      `DELETE FROM bot_logs WHERE bot_id = ? AND id <= (SELECT id FROM bot_logs WHERE bot_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?)`,
    );
    for (const { bot_id } of bots) del.run(bot_id, bot_id, this.cap);
  }
}
