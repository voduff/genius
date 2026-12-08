import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Copy, Database, MoreHorizontal, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { KvEntry, KvScope } from '@genius/shared';
import { Button, Dialog, DialogContent, EmptyState, Field, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Segmented, Select, Skeleton, Textarea } from '@/components/ui';
import { ErrorState } from '@/components/page';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { copyText } from '@/components/copy-button';
import { useBotContext } from '@/app/bot-layout';
import { api, ApiError, qk } from '@/lib/api';
import { absoluteTime, previewValue, relativeTime } from '@/lib/format';
import { useDebounced, useDocumentTitle } from '@/lib/hooks';
import { cn } from '@/lib/cn';

const PAGE = 50;
/** Stacked on small screens, a 5-column table from md up. */
const ROW_GRID = 'grid gap-x-4 gap-y-1 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,13rem)_7rem_2rem]';
const SCOPES: KvScope[] = ['global', 'guild', 'user', 'member', 'channel'];
const SCOPE_HELP: Record<KvScope, { label: string; id: string; placeholder: string }> = {
  global: { label: 'Global', id: '', placeholder: '' },
  guild: { label: 'Server', id: 'Server ID', placeholder: '123456789012345678' },
  user: { label: 'User', id: 'User ID', placeholder: '123456789012345678' },
  member: { label: 'Member', id: 'Server ID:User ID', placeholder: 'guildId:userId' },
  channel: { label: 'Channel', id: 'Channel ID', placeholder: '123456789012345678' },
};

function parseValue(raw: string): { value: unknown; json: boolean } {
  const t = raw.trim();
  if (!t) return { value: '', json: false };
  try {
    return { value: JSON.parse(t), json: true };
  } catch {
    return { value: raw, json: false };
  }
}

function stringifyValue(v: unknown): string {
  if (typeof v === 'string') {
    // Keep plain strings readable unless they'd be mis-parsed as JSON.
    try {
      JSON.parse(v);
      return JSON.stringify(v);
    } catch {
      return v;
    }
  }
  return JSON.stringify(v, null, 2) ?? '';
}

function EntryDialog({ botId, entry, open, onOpenChange }: { botId: string; entry: KvEntry | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [scope, setScope] = useState<KvScope>('global');
  const [scopeId, setScopeId] = useState('');
  const [key, setKey] = useState('');
  const [raw, setRaw] = useState('');
  useEffect(() => {
    if (!open) return;
    setScope(entry?.scope ?? 'global');
    setScopeId(entry?.scopeId ?? '');
    setKey(entry?.key ?? '');
    setRaw(entry ? stringifyValue(entry.value) : '');
    m.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry]);

  const parsed = parseValue(raw);
  const m = useMutation({
    mutationFn: () => api.data.put(botId, { scope, scopeId: scope === 'global' ? '' : scopeId.trim(), key: key.trim(), value: parsed.value }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['bots', botId, 'data'] });
      toast.success(entry ? 'Entry updated' : 'Entry added');
      onOpenChange(false);
    },
    onError: (e) => {
      if (!(e instanceof ApiError && e.fields)) toast.error("Couldn't save", { description: e.message });
    },
  });
  const f = m.error instanceof ApiError ? m.error.fields : undefined;
  const valid = key.trim() && (scope === 'global' || scopeId.trim());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={entry ? 'Edit entry' : 'Add entry'}
        description={entry ? undefined : 'Saving an existing scope and key overwrites it.'}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" form="kv-form" loading={m.isPending} disabled={!valid}>
              Save
            </Button>
          </>
        }
      >
        <form
          id="kv-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) m.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
            <Field label="Scope" error={f?.scope}>
              <Select value={scope} onChange={(e) => setScope(e.target.value as KvScope)} disabled={!!entry}>
                {SCOPES.map((s) => (
                  <option key={s} value={s}>
                    {SCOPE_HELP[s].label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={scope === 'global' ? 'Scope ID' : SCOPE_HELP[scope].id} error={f?.scopeId}>
              <Input value={scope === 'global' ? '' : scopeId} onChange={(e) => setScopeId(e.target.value)} disabled={scope === 'global' || !!entry} placeholder={scope === 'global' ? 'Not needed for global' : SCOPE_HELP[scope].placeholder} className="font-mono text-[13px]" />
            </Field>
          </div>
          <Field label="Key" error={f?.key}>
            <Input value={key} onChange={(e) => setKey(e.target.value)} disabled={!!entry} placeholder="xp" className="font-mono text-[13px]" autoFocus={!entry} />
          </Field>
          <Field label="Value" error={f?.value} help={raw.trim() ? (parsed.json ? `Valid JSON · ${Array.isArray(parsed.value) ? 'array' : parsed.value === null ? 'null' : typeof parsed.value}` : 'Not valid JSON — will be saved as text') : 'JSON (numbers, objects, arrays, true/false) or plain text.'}>
            <Textarea value={raw} onChange={(e) => setRaw(e.target.value)} className="min-h-40 font-mono text-[13px]" spellCheck={false} placeholder={'42\n{"level": 3, "xp": 1200}\nhello world'} autoFocus={!!entry} />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function BotDatabasePage() {
  const { bot } = useBotContext();
  useDocumentTitle(`Database · ${bot.name}`);
  const qc = useQueryClient();
  const [scope, setScope] = useState<KvScope | 'all'>('all');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 250);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<KvEntry | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState<KvEntry | null>(null);
  const [clearing, setClearing] = useState(false);

  useEffect(() => setPage(0), [scope, q]);

  const params = { scope: scope === 'all' ? undefined : scope, q: q || undefined, limit: PAGE, offset: page * PAGE };
  const data = useQuery({ queryKey: qk.data(bot.id, params), queryFn: () => api.data.list(bot.id, params), placeholderData: keepPreviousData });
  const total = data.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));

  const remove = async (e: KvEntry) => {
    try {
      await api.data.remove(bot.id, e.id);
      qc.invalidateQueries({ queryKey: ['bots', bot.id, 'data'] });
      toast.success(`Deleted ${e.key}`);
    } catch (err) {
      toast.error("Couldn't delete", { description: (err as Error).message });
      throw err;
    }
  };
  const clearAll = async () => {
    try {
      await api.data.clear(bot.id);
      qc.invalidateQueries({ queryKey: ['bots', bot.id, 'data'] });
      toast.success('Database cleared');
    } catch (err) {
      toast.error("Couldn't clear", { description: (err as Error).message });
      throw err;
    }
  };

  const openNew = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  const openEdit = (e: KvEntry) => {
    setEditing(e);
    setDialogOpen(true);
  };
  const isFiltered = !!q || scope !== 'all';
  const entries = data.data?.entries ?? [];

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-[13px] leading-5 text-muted">
        Key/value storage for your flows’ database blocks. Global values are shared bot-wide; Server, User and Channel keep one value per ID; Member keeps one per user per server.
      </p>

      {/* Narrow: scope filter on its own row, search + actions below. Wide: one aligned row. */}
      <div className="@container">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 basis-full @3xl:basis-auto">
            <Segmented value={scope} onChange={setScope} aria-label="Scope" className="overflow-x-auto" options={[{ value: 'all', label: 'All' }, ...SCOPES.map((s) => ({ value: s, label: SCOPE_HELP[s].label }))]} />
          </div>
          <div className="relative min-w-0 flex-1 @3xl:max-w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search keys" aria-label="Search keys" className="h-8 pl-8 text-[13px]" />
          </div>
          <div className="flex shrink-0 items-center gap-2 @3xl:ml-auto">
            {(total > 0 || isFiltered) && (
              <Button size="sm" variant="ghost" onClick={() => setClearing(true)}>
                Clear all
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={openNew}>
              <Plus /> Add entry
            </Button>
          </div>
        </div>
      </div>

      {data.error ? (
        <ErrorState title="Couldn’t load the database" error={data.error} onRetry={() => data.refetch()} />
      ) : data.isPending ? (
        <div className="overflow-hidden rounded-xl border border-border bg-surface" aria-hidden>
          <div className="hidden h-9 border-b border-border md:block" />
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className={cn(ROW_GRID, 'min-h-12 items-center border-b border-border px-4 py-3 last:border-0')}>
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className={cn('h-3.5', ['w-3/4', 'w-1/2', 'w-2/3'][i % 3])} />
              <Skeleton className="hidden h-3.5 w-20 md:block" />
              <Skeleton className="hidden h-3.5 w-16 justify-self-end md:block" />
            </div>
          ))}
        </div>
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<Database />}
          title={isFiltered ? 'No matching entries' : 'No data yet'}
          description={isFiltered ? 'Try a different search or scope.' : 'Entries appear here when your flows save data. You can also add one by hand with Add entry.'}
          action={
            isFiltered ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setSearch('');
                  setScope('all');
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className={cn('overflow-hidden rounded-xl border border-border bg-surface transition-opacity duration-150', data.isPlaceholderData && 'opacity-60')}>
          {/* Column headers on md+; below that each entry stacks into key / value / meta. */}
          <div className={cn(ROW_GRID, 'hidden h-9 items-center border-b border-border px-4 text-xs font-medium text-muted md:grid')} aria-hidden>
            <span>Key</span>
            <span>Value</span>
            <span>Scope</span>
            <span className="text-right">Updated</span>
            <span />
          </div>
          <ul className="divide-y divide-border">
            {entries.map((e) => (
              <li key={e.id} className={cn(ROW_GRID, 'group relative min-h-12 items-center px-4 py-2.5 transition-colors duration-150 ease-out focus-within:bg-surface-2/60 hover:bg-surface-2/60')}>
                <button
                  type="button"
                  onClick={() => openEdit(e)}
                  className="min-w-0 truncate pr-10 text-left font-mono text-[13px] font-medium outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring md:pr-0"
                  title={e.key}
                  aria-label={`Edit ${e.key}`}
                >
                  {e.key}
                </button>
                <span className="min-w-0 truncate pr-10 font-mono text-[13px] text-muted md:pr-0" title={previewValue(e.value, 2000)}>
                  {previewValue(e.value)}
                </span>
                <span className="flex min-w-0 items-baseline gap-1.5 text-xs text-muted md:text-[13px]">
                  <span className="shrink-0">{SCOPE_HELP[e.scope]?.label ?? e.scope}</span>
                  {e.scopeId && (
                    <span className="min-w-0 truncate font-mono text-xs" title={e.scopeId}>
                      {e.scopeId}
                    </span>
                  )}
                  <span className="shrink-0 md:hidden" title={absoluteTime(e.updatedAt)}>
                    · {relativeTime(e.updatedAt)}
                  </span>
                </span>
                <span className="hidden text-right text-[13px] whitespace-nowrap text-muted md:block" title={absoluteTime(e.updatedAt)}>
                  {relativeTime(e.updatedAt)}
                </span>
                <div className="absolute top-2 right-2 z-10 md:static md:justify-self-end">
                  <Menu modal={false}>
                    <MenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={`Actions for ${e.key}`}>
                        <MoreHorizontal />
                      </Button>
                    </MenuTrigger>
                    <MenuContent>
                      <MenuItem onSelect={() => openEdit(e)}>
                        <Pencil /> Edit
                      </MenuItem>
                      <MenuItem onSelect={async () => (await copyText(typeof e.value === 'string' ? e.value : JSON.stringify(e.value, null, 2))) && toast.success('Value copied')}>
                        <Copy /> Copy value
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem danger onSelect={() => setDeleting(e)}>
                        <Trash2 /> Delete
                      </MenuItem>
                    </MenuContent>
                  </Menu>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex h-11 items-center justify-between border-t border-border px-4 text-xs text-muted">
            <span className="tabular-nums">
              {page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total.toLocaleString()}
            </span>
            {pages > 1 && (
              <div className="-mr-2 flex items-center gap-1">
                <Button size="icon" variant="ghost" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
                  <ChevronLeft />
                </Button>
                <span className="px-1 tabular-nums">
                  {page + 1} / {pages}
                </span>
                <Button size="icon" variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
                  <ChevronRight />
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      <EntryDialog botId={bot.id} entry={editing} open={dialogOpen} onOpenChange={setDialogOpen} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete entry?"
        description={deleting ? <span>Removes <span className="font-mono text-fg">{deleting.key}</span>{deleting.scopeId ? <> for <span className="font-mono">{deleting.scopeId}</span></> : null}.</span> : undefined}
        onConfirm={() => deleting && remove(deleting)}
      />
      <ConfirmDialog open={clearing} onOpenChange={setClearing} title="Clear the entire database?" description="Every key in every scope is permanently deleted. Flows that rely on stored data will start fresh." confirmLabel="Clear database" confirmText={bot.name} onConfirm={clearAll} />
    </div>
  );
}
