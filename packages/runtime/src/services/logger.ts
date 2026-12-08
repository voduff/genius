import type { LogEntry, LogLevel } from '@genius/shared';

export interface LogMeta {
  flowId?: string;
  nodeId?: string;
}

export type LogFn = (level: LogLevel, message: string, meta?: LogMeta) => void;

/**
 * Rate-limited log emitter: allows `burst` entries per window; extra entries are counted and
 * summarized as "N log messages suppressed" when the window rolls over.
 */
export class RateLimitedLogger {
  private windowStart = Date.now();
  private count = 0;
  private suppressed = 0;
  private flushTimer: NodeJS.Timeout | null = null;

  constructor(
    private emit: (entry: LogEntry) => void,
    private opts: { burst?: number; windowMs?: number; maxLength?: number } = {},
  ) {}

  log: LogFn = (level, message, meta) => {
    const burst = this.opts.burst ?? 50;
    const windowMs = this.opts.windowMs ?? 10_000;
    const now = Date.now();
    if (now - this.windowStart >= windowMs) this.roll(now);
    if (this.count >= burst) {
      this.suppressed++;
      if (!this.flushTimer) {
        this.flushTimer = setTimeout(() => this.roll(Date.now()), Math.max(0, windowMs - (now - this.windowStart)));
        this.flushTimer.unref?.();
      }
      return;
    }
    this.count++;
    const max = this.opts.maxLength ?? 4000;
    const text = message.length > max ? message.slice(0, max) + '… (truncated)' : message;
    const entry: LogEntry = { ts: now, level, message: text };
    if (meta?.flowId) entry.flowId = meta.flowId;
    if (meta?.nodeId) entry.nodeId = meta.nodeId;
    try {
      this.emit(entry);
    } catch {
      /* never throw from logging */
    }
  };

  private roll(now: number) {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    const suppressed = this.suppressed;
    this.windowStart = now;
    this.count = 0;
    this.suppressed = 0;
    if (suppressed > 0) {
      this.count = 1;
      try {
        this.emit({ ts: now, level: 'warn', message: `${suppressed} log message${suppressed === 1 ? '' : 's'} suppressed (rate limit)` });
      } catch {
        /* ignore */
      }
    }
  }

  dispose() {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
  }
}
