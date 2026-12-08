import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, MoreHorizontal, Pencil, Plus, Search, SquareSlash, Store, Trash2, Upload, Workflow, Zap } from 'lucide-react';
import { toast } from 'sonner';
import type { FlowKind, FlowSummary } from '@genius/shared';
import { Button, buttonClasses, EmptyState, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Skeleton, Switch, Tooltip } from '@/components/ui';
import { ErrorState, SectionHeader } from '@/components/page';
import { BlockTile, blockLabel } from '@/components/block-icon';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { NewFlowDialog } from '@/components/new-flow-dialog';
import { ListingDialog } from '@/components/listing-dialog';
import { useBotContext } from '@/app/bot-layout';
import { api, qk } from '@/lib/api';
import { absoluteTime, pluralize, relativeTime } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import { cn } from '@/lib/cn';

function FlowRow({ flow, onPublish, onDelete }: { flow: FlowSummary; onPublish: () => void; onDelete: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const editorUrl = `/app/bots/${flow.botId}/flows/${flow.id}`;

  const toggle = useMutation({
    mutationFn: (enabled: boolean) => api.flows.update(flow.id, { enabled }),
    onMutate: async (enabled) => {
      await qc.cancelQueries({ queryKey: qk.flows(flow.botId) });
      const prev = qc.getQueryData<FlowSummary[]>(qk.flows(flow.botId));
      qc.setQueryData<FlowSummary[]>(qk.flows(flow.botId), (l) => l?.map((f) => (f.id === flow.id ? { ...f, enabled } : f)));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.flows(flow.botId), ctx.prev);
      toast.error("Couldn't update", { description: e.message });
    },
    onSuccess: (_f, enabled) => toast.success(`${flow.name} ${enabled ? 'enabled' : 'disabled'}`),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.flows(flow.botId) }),
  });

  const duplicate = useMutation({
    mutationFn: () => api.flows.duplicate(flow.id),
    onSuccess: (f) => {
      qc.invalidateQueries({ queryKey: qk.flows(flow.botId) });
      qc.invalidateQueries({ queryKey: qk.bot(flow.botId) });
      toast.success(`Duplicated as “${f.name}”`, { action: { label: 'Open', onClick: () => navigate(`/app/bots/${f.botId}/flows/${f.id}`) } });
    },
    onError: (e) => toast.error("Couldn't duplicate", { description: e.message }),
  });

  const trigger = blockLabel(flow.triggerType);

  return (
    <li className="group relative flex min-h-16 items-center gap-3 px-4 py-3 transition-colors duration-150 ease-out focus-within:bg-surface-2/60 hover:bg-surface-2/60">
      <BlockTile type={flow.triggerType} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Link to={editorUrl} className={cn('truncate text-sm leading-5 font-medium outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring', !flow.enabled && 'text-muted')} title={flow.name}>
            {flow.name}
          </Link>
          {flow.marketplaceItemId && (
            <Tooltip content="Published to the marketplace">
              <Store className="relative z-10 size-3.5 shrink-0 text-muted" aria-label="Published to the marketplace" />
            </Tooltip>
          )}
        </div>
        {/* One muted line: the description, or the trigger when there is none (the trigger column is hidden on narrow lists). */}
        {flow.description ? (
          <p className="truncate text-[13px] leading-5 text-muted" title={flow.description}>
            {flow.description}
          </p>
        ) : (
          <p className="text-[13px] leading-5 text-muted @2xl:hidden">{trigger}</p>
        )}
      </div>
      <span className="hidden w-44 shrink-0 text-[13px] text-muted @2xl:block">{trigger}</span>
      <span className="hidden w-20 shrink-0 text-right text-[13px] text-muted tabular-nums @3xl:block">{pluralize(flow.nodeCount, 'block')}</span>
      <span className="hidden w-28 shrink-0 text-right text-[13px] text-muted @4xl:block" title={absoluteTime(flow.updatedAt)}>
        {relativeTime(flow.updatedAt)}
      </span>
      <div className="relative z-10 flex shrink-0 items-center gap-2 pl-1">
        <Tooltip content={flow.enabled ? 'Enabled' : 'Disabled'}>
          <span className="flex">
            <Switch checked={flow.enabled} onCheckedChange={(v) => toggle.mutate(v)} aria-label={`${flow.name} enabled`} />
          </span>
        </Tooltip>
        <Menu modal={false}>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={`Actions for ${flow.name}`}>
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={() => navigate(editorUrl)}>
              <Pencil /> Open editor
            </MenuItem>
            <MenuItem onSelect={() => duplicate.mutate()}>
              <Copy /> Duplicate
            </MenuItem>
            <MenuItem onSelect={onPublish}>
              <Upload /> Publish to marketplace
            </MenuItem>
            {flow.marketplaceItemId && (
              <MenuItem onSelect={() => navigate(`/app/marketplace/${flow.marketplaceItemId}`)}>
                <ExternalLink /> View listing
              </MenuItem>
            )}
            <MenuSeparator />
            <MenuItem danger onSelect={onDelete}>
              <Trash2 /> Delete
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </li>
  );
}

const listClass = '@container divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface';

function RowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul className={listClass} aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex min-h-16 items-center gap-3 px-4 py-3">
          <Skeleton className="size-8 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
          <Skeleton className="h-5 w-9 rounded-full" />
          <Skeleton className="size-8 rounded-lg" />
        </li>
      ))}
    </ul>
  );
}

/**
 * A titled group of rows. The section header never repeats the create button — the page has one
 * primary "New"; an empty section offers a single quiet contextual link instead.
 */
function FlowSection({ kind, flows, onNew, onPublish, onDelete, filtered }: { kind: FlowKind; flows: FlowSummary[]; onNew: () => void; onPublish: (f: FlowSummary) => void; onDelete: (f: FlowSummary) => void; filtered: boolean }) {
  const isCmd = kind === 'command';
  return (
    <section>
      <SectionHeader
        className="mb-3"
        title={
          <>
            {isCmd ? 'Commands' : 'Events'}
            <span className="ml-2 font-normal text-muted tabular-nums">{flows.length}</span>
          </>
        }
        description={isCmd ? 'Slash and context-menu commands people run.' : 'Flows that react to things happening in your servers.'}
      />
      {flows.length === 0 ? (
        <p className="py-1 text-[13px] text-muted">
          {filtered ? (
            `No ${isCmd ? 'commands' : 'events'} match your search.`
          ) : (
            <>
              {isCmd ? 'No commands yet.' : 'No events yet.'}{' '}
              <button type="button" onClick={onNew} className="rounded-sm font-medium text-fg underline decoration-border-strong underline-offset-4 transition-colors hover:decoration-fg">
                {isCmd ? 'Add a command' : 'Add an event'}
              </button>
            </>
          )}
        </p>
      ) : (
        <ul className={listClass}>
          {flows.map((f) => (
            <FlowRow key={f.id} flow={f} onPublish={() => onPublish(f)} onDelete={() => onDelete(f)} />
          ))}
        </ul>
      )}
    </section>
  );
}

export default function BotFlowsPage() {
  const { bot } = useBotContext();
  useDocumentTitle(`Commands & Events · ${bot.name}`);
  const qc = useQueryClient();
  const flows = useQuery({ queryKey: qk.flows(bot.id), queryFn: () => api.flows.list(bot.id) });
  const [q, setQ] = useState('');
  const [newKind, setNewKind] = useState<FlowKind | null>(null);
  const [lastKind, setLastKind] = useState<FlowKind>('command');
  const [publishing, setPublishing] = useState<FlowSummary | null>(null);
  const [deleting, setDeleting] = useState<FlowSummary | null>(null);

  const filtered = useMemo(() => {
    const list = [...(flows.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    const s = q.trim().toLowerCase();
    return s ? list.filter((f) => f.name.toLowerCase().includes(s) || f.description.toLowerCase().includes(s) || (f.triggerType ?? '').includes(s)) : list;
  }, [flows.data, q]);

  const remove = async (f: FlowSummary) => {
    try {
      await api.flows.remove(f.id);
      qc.setQueryData<FlowSummary[]>(qk.flows(bot.id), (l) => l?.filter((x) => x.id !== f.id));
      qc.invalidateQueries({ queryKey: qk.bot(bot.id) });
      qc.invalidateQueries({ queryKey: qk.bots });
      toast.success(`Deleted “${f.name}”`);
    } catch (e) {
      toast.error("Couldn't delete", { description: (e as Error).message });
      throw e;
    }
  };

  const openNew = (k: FlowKind) => {
    setLastKind(k);
    setNewKind(k);
  };

  const total = flows.data?.length ?? 0;
  const searching = !!q.trim();

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name or trigger" aria-label="Filter commands and events" className="h-8 pl-8 text-[13px]" />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Link to="/app/marketplace" className={buttonClasses({ variant: 'ghost', size: 'sm', className: 'hidden sm:inline-flex' })}>
            <Store /> Browse marketplace
          </Link>
          <Menu modal={false}>
            <MenuTrigger asChild>
              <Button size="sm" variant="primary">
                <Plus /> New
              </Button>
            </MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => openNew('command')}>
                <SquareSlash /> Command
              </MenuItem>
              <MenuItem onSelect={() => openNew('event')}>
                <Zap /> Event
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </div>

      {flows.error ? (
        <ErrorState title="Couldn’t load commands and events" error={flows.error} onRetry={() => flows.refetch()} />
      ) : flows.isPending ? (
        <>
          <section>
            <div className="mb-3 space-y-2 py-0.5" aria-hidden>
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-64 max-w-full" />
            </div>
            <RowsSkeleton />
          </section>
        </>
      ) : total === 0 ? (
        <EmptyState
          icon={<Workflow />}
          title="No commands or events yet"
          description="Create a slash command like /ping, react to new members or messages — or start from a marketplace template."
          action={
            <Button size="sm" variant="secondary" onClick={() => openNew('command')}>
              <Plus /> New command
            </Button>
          }
        />
      ) : (
        <>
          <FlowSection kind="command" flows={filtered.filter((f) => f.kind === 'command')} onNew={() => openNew('command')} onPublish={setPublishing} onDelete={setDeleting} filtered={searching} />
          <FlowSection kind="event" flows={filtered.filter((f) => f.kind === 'event')} onNew={() => openNew('event')} onPublish={setPublishing} onDelete={setDeleting} filtered={searching} />
        </>
      )}

      <NewFlowDialog botId={bot.id} open={newKind !== null} onOpenChange={(o) => !o && setNewKind(null)} kind={newKind ?? lastKind} />
      {publishing && <ListingDialog mode="publish" flow={publishing} open onOpenChange={(o) => !o && setPublishing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete “${deleting?.name ?? ''}”?`}
        description="The flow is removed from your bot immediately. Marketplace listings you published stay up."
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}
