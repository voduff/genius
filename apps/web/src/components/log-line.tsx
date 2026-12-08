import { memo } from 'react';
import type { LogEntry, LogLevel } from '@genius/shared';
import { formatClock } from '@/lib/format';
import { cn } from '@/lib/cn';

/** Colour only where it means something: warnings and errors. Info and debug stay neutral. */
export const LEVEL_STYLES: Record<LogLevel, { badge: string; text: string; label: string }> = {
  debug: { badge: 'text-subtle', text: 'text-muted', label: 'DBG' },
  info: { badge: 'text-muted', text: 'text-fg', label: 'INF' },
  warn: { badge: 'text-warning', text: 'text-fg', label: 'WRN' },
  error: { badge: 'text-danger', text: 'text-fg', label: 'ERR' },
};

function Chip({ children, title, onClick }: { children: string; title: string; onClick?: () => void }) {
  return (
    <button type="button" title={title} onClick={onClick} className="ml-2 inline-flex h-[18px] shrink-0 items-center rounded bg-surface-2 px-1.5 align-middle text-xs text-muted transition-colors hover:bg-surface-3 hover:text-fg">
      {children}
    </button>
  );
}

export const LogLine = memo(function LogLine({ entry, onFilter, highlight }: { entry: LogEntry; onFilter?: (q: string) => void; highlight?: string }) {
  const s = LEVEL_STYLES[entry.level] ?? LEVEL_STYLES.info;
  return (
    <div className={cn('flex items-start gap-3 px-4 py-0.5 font-mono text-xs leading-5 hover:bg-surface-2/60', entry.level === 'error' && 'bg-danger/[0.06]', entry.level === 'warn' && 'bg-warning/[0.04]')}>
      <span className="shrink-0 text-subtle tabular-nums select-none" title={new Date(entry.ts).toLocaleString()}>
        {formatClock(entry.ts)}
      </span>
      <span className={cn('w-7 shrink-0 font-medium select-none', s.badge)}>{s.label}</span>
      <span className={cn('min-w-0 flex-1 break-words whitespace-pre-wrap', s.text)}>
        <Highlighted text={entry.message} q={highlight} />
        {entry.flowId && (
          <Chip title={`Filter by flow ${entry.flowId}`} onClick={onFilter && (() => onFilter(entry.flowId!))}>
            {`flow:${entry.flowId.slice(0, 8)}`}
          </Chip>
        )}
        {entry.nodeId && (
          <Chip title={`Filter by node ${entry.nodeId}`} onClick={onFilter && (() => onFilter(entry.nodeId!))}>
            {`node:${entry.nodeId.slice(0, 8)}`}
          </Chip>
        )}
      </span>
    </div>
  );
});

function Highlighted({ text, q }: { text: string; q?: string }) {
  if (!q) return <>{text}</>;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-sm bg-warning/30 text-inherit">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}
