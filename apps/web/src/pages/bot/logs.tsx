import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, Download, Pause, Play, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { LogEntry, LogLevel } from '@genius/shared';
import { Button, Input, Kbd, Segmented, Skeleton, Tooltip } from '@/components/ui';
import { ErrorState } from '@/components/page';
import { LogLine } from '@/components/log-line';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useBotContext } from '@/app/bot-layout';
import { api, qk } from '@/lib/api';
import { LOG_CAP, useBotLogs } from '@/lib/bots';
import { useDebounced, useDocumentTitle } from '@/lib/hooks';
import { cn } from '@/lib/cn';

type LevelFilter = 'all' | LogLevel;
const EMPTY: LogEntry[] = [];

function toText(entries: LogEntry[]) {
  return entries
    .map((e) => {
      const ids = [e.flowId && `flow=${e.flowId}`, e.nodeId && `node=${e.nodeId}`].filter(Boolean).join(' ');
      return `${new Date(e.ts).toISOString()} ${e.level.toUpperCase().padEnd(5)} ${e.message}${ids ? `  [${ids}]` : ''}`;
    })
    .join('\n');
}

export default function BotLogsPage() {
  const { bot, live } = useBotContext();
  useDocumentTitle(`Logs · ${bot.name}`);
  const qc = useQueryClient();
  const logs = useBotLogs(bot.id);
  const all = logs.data ?? EMPTY;

  const [level, setLevel] = useState<LevelFilter>('all');
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 150).trim();
  const [paused, setPaused] = useState<LogEntry[] | null>(null);
  const [stick, setStick] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const source = paused ?? all;
  const newWhilePaused = useMemo(() => {
    if (!paused) return 0;
    const last = paused[paused.length - 1];
    if (!last) return all.length;
    let n = 0;
    for (let i = all.length - 1; i >= 0 && all[i] !== last && all[i].ts >= last.ts; i--) n++;
    return n;
  }, [paused, all]);

  const visible = useMemo(() => {
    const ql = q.toLowerCase();
    const out = source.filter((e) => (level === 'all' || e.level === level) && (!ql || e.message.toLowerCase().includes(ql) || e.flowId?.includes(q) || e.nodeId?.includes(q)));
    return out.length > LOG_CAP ? out.slice(-LOG_CAP) : out;
  }, [source, level, q]);

  // Stick to bottom when new lines arrive.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick) el.scrollTop = el.scrollHeight;
  }, [visible, stick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (atBottom !== stick) setStick(atBottom);
  };

  const jumpToBottom = () => {
    setStick(true);
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  const download = () => {
    const blob = new Blob([toText(source)], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bot.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}-logs-${new Date().toISOString().slice(0, 19).replace(/:/g, '')}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const clear = async () => {
    try {
      await api.bots.clearLogs(bot.id);
      qc.setQueryData<LogEntry[]>(qk.botLogs(bot.id), []);
      setPaused(null);
      toast.success('Logs cleared');
    } catch (e) {
      toast.error("Couldn't clear logs", { description: (e as Error).message });
      throw e;
    }
  };

  const hasFilters = level !== 'all' || !!query;

  return (
    // Fills the space left under the bot header; the console scrolls internally.
    <div className="flex flex-1 flex-col gap-3">
      {/* Narrow: level filter on its own row, search + actions below. Wide: one aligned row. */}
      <div className="@container shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 basis-full @2xl:basis-auto">
            <Segmented
              value={level}
              onChange={setLevel}
              aria-label="Log level"
              className="overflow-x-auto"
              options={[
                { value: 'all', label: 'All' },
                { value: 'debug', label: 'Debug' },
                { value: 'info', label: 'Info' },
                { value: 'warn', label: 'Warn' },
                { value: 'error', label: 'Error' },
              ]}
            />
          </div>
          <div className="relative min-w-0 flex-1 @2xl:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search logs" aria-label="Search logs" aria-keyshortcuts="/" className="h-8 pr-9 pl-8 text-[13px]" />
            {query ? (
              <button onClick={() => setQuery('')} className="absolute top-1/2 right-0.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted transition-colors hit-area hover:bg-surface-2 hover:text-fg" aria-label="Clear search">
                <X className="size-3.5" />
              </button>
            ) : (
              <Kbd className="pointer-events-none absolute top-1/2 right-1.5 hidden -translate-y-1/2 sm:inline-flex">/</Kbd>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1 @2xl:ml-auto">
            <Button size="sm" variant="secondary" onClick={() => setPaused(paused ? null : all)} aria-pressed={!!paused} className="mr-1">
              {paused ? <Play /> : <Pause />}
              {paused ? 'Resume' : 'Pause'}
            </Button>
            <Tooltip content="Download as .txt">
              <Button size="icon" variant="ghost" onClick={download} disabled={!source.length} aria-label="Download logs">
                <Download />
              </Button>
            </Tooltip>
            <Tooltip content="Clear logs">
              <Button size="icon" variant="ghost" onClick={() => setConfirmClear(true)} disabled={!all.length} aria-label="Clear logs">
                <Trash2 />
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>

      <div className="relative flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-xl border border-border bg-bg">
        <div className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-border px-4 text-xs text-muted">
          <span className="flex items-center gap-2" aria-live="polite">
            <span className={cn('size-1.5 rounded-full', paused ? 'bg-warning' : live ? 'bg-success' : 'bg-subtle')} aria-hidden />
            {paused ? `Paused${newWhilePaused ? ` · ${newWhilePaused.toLocaleString()} new` : ''}` : live ? 'Streaming' : 'Reconnecting…'}
          </span>
          <span className="tabular-nums">
            {visible.length.toLocaleString()} {visible.length === 1 ? 'line' : 'lines'}
            {all.length >= LOG_CAP && ` · last ${LOG_CAP.toLocaleString()} kept`}
          </span>
        </div>
        {/* basis-0 + grow: takes the remaining height without letting long logs stretch the page. */}
        <div ref={scroller} onScroll={onScroll} className="flex min-h-0 flex-[1_1_0px] flex-col overflow-y-auto py-2 focus-visible:-outline-offset-2 [&>*]:shrink-0" role="log" aria-live="off" aria-label="Bot logs" tabIndex={0}>
          {logs.isPending ? (
            <div className="space-y-0 px-4" aria-hidden>
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="flex h-6 items-center gap-3">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-3 w-6" />
                  <Skeleton className={cn('h-3', ['w-2/3', 'w-1/2', 'w-3/5', 'w-2/5'][i % 4])} />
                </div>
              ))}
            </div>
          ) : logs.error ? (
            <ErrorState className="m-auto" title="Couldn’t load logs" error={logs.error} onRetry={() => logs.refetch()} />
          ) : visible.length === 0 ? (
            <div className="m-auto flex flex-col items-center px-6 py-10 text-center">
              {source.length === 0 ? (
                <>
                  <p className="text-sm font-medium">No logs yet</p>
                  <p className="mt-1 text-[13px] text-muted">{bot.status === 'running' ? 'Waiting for activity…' : 'Start the bot to stream its output here.'}</p>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium">No matching lines</p>
                  <p className="mt-1 text-[13px] text-muted">Nothing matches the current level or search.</p>
                  {hasFilters && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="mt-4"
                      onClick={() => {
                        setLevel('all');
                        setQuery('');
                      }}
                    >
                      Clear filters
                    </Button>
                  )}
                </>
              )}
            </div>
          ) : (
            <>
              {visible.map((e, i) => (
                <LogLine key={e.id ?? `${e.ts}-${i}`} entry={e} highlight={q || undefined} onFilter={setQuery} />
              ))}
              {!paused && bot.status === 'running' && (
                <div className="px-4 pt-1" aria-hidden>
                  <span className="inline-block h-3.5 w-1.5 translate-y-0.5 animate-[caret-blink_1s_steps(1)_infinite] bg-subtle" />
                </div>
              )}
            </>
          )}
        </div>
        {!stick && visible.length > 0 && (
          <button onClick={jumpToBottom} className="absolute right-4 bottom-4 inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-popover px-3 text-xs font-medium shadow-md transition-colors duration-150 hover:bg-surface-2">
            <ArrowDown className="size-3.5" /> Jump to latest
          </button>
        )}
      </div>

      <ConfirmDialog open={confirmClear} onOpenChange={setConfirmClear} title="Clear all logs?" description={`Permanently deletes stored logs for ${bot.name}.`} confirmLabel="Clear logs" onConfirm={clear} />
    </div>
  );
}
