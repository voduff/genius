import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bot as BotIcon, Check, Download, Heart, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { CATEGORIES, getBlock, type MarketplaceItem } from '@genius/shared';
import { Button, buttonClasses, Card, Dialog, DialogContent, EmptyState, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Skeleton, Spinner } from '@/components/ui';
import { ErrorState } from '@/components/page';
import { Avatar } from '@/components/avatar';
import { BlockIcon, blockLabel } from '@/components/block-icon';
import { Markdown } from '@/components/markdown';
import { StatusDot } from '@/components/status';
import { ListingDialog } from '@/components/listing-dialog';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { NewBotDialog } from '@/components/new-bot-dialog';
import { PageContainer } from '@/app/app-layout';
import { api, ApiError, qk } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { useBots } from '@/lib/bots';
import { absoluteTime, formatNumber, pluralize, relativeTime } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import { cn } from '@/lib/cn';

/** Main column + a fixed-width meta panel from lg up. */
const DETAIL_GRID = 'grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]';

const FlowPreview = lazy(() => import('@/features/editor/preview').then((m) => ({ default: m.FlowPreview })));

function InstallDialog({ item, open, onOpenChange }: { item: MarketplaceItem; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const bots = useBots();
  const [botId, setBotId] = useState('');
  const [newBot, setNewBot] = useState(false);
  useEffect(() => {
    if (open && !botId && bots.data?.length) setBotId(bots.data[0].id);
  }, [open, bots.data, botId]);

  const m = useMutation({
    mutationFn: () => api.marketplace.install(item.id, { botId }),
    onSuccess: (flow) => {
      const bot = bots.data?.find((b) => b.id === flow.botId);
      qc.invalidateQueries({ queryKey: qk.flows(flow.botId) });
      qc.invalidateQueries({ queryKey: qk.bot(flow.botId) });
      qc.invalidateQueries({ queryKey: qk.bots });
      qc.setQueryData<MarketplaceItem>(qk.marketplaceItem(item.id), (it) => (it ? { ...it, installs: it.installs + 1 } : it));
      qc.invalidateQueries({ queryKey: ['marketplace'], refetchType: 'none' });
      onOpenChange(false);
      toast.success(`Installed to ${bot?.name ?? 'your bot'}`, {
        description: `“${flow.name}” is ready to customise.`,
        action: { label: 'Open in editor', onClick: () => navigate(`/app/bots/${flow.botId}/flows/${flow.id}`) },
      });
    },
    onError: (e) => toast.error("Couldn't install", { description: e.message }),
  });

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          title={`Install “${item.name}”`}
          description="A copy is added to the bot you pick. You can edit it freely afterwards."
          footer={
            <>
              <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" onClick={() => m.mutate()} loading={m.isPending} disabled={!botId}>
                <Download /> Install
              </Button>
            </>
          }
        >
          {bots.isPending ? (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          ) : !bots.data?.length ? (
            <EmptyState
              className="py-6"
              icon={<BotIcon />}
              title="You don’t have a bot yet"
              description="Create one first, then install this flow into it."
              action={
                <Button size="sm" variant="secondary" onClick={() => setNewBot(true)}>
                  <Plus /> New bot
                </Button>
              }
            />
          ) : (
            <div role="radiogroup" aria-label="Bot" className="space-y-1">
              {bots.data.map((b) => {
                const active = b.id === botId;
                return (
                  <button
                    key={b.id}
                    role="radio"
                    aria-checked={active}
                    onClick={() => setBotId(b.id)}
                    onDoubleClick={() => m.mutate()}
                    className={cn('flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors duration-150 ease-out', active ? 'border-border-strong bg-surface-2' : 'border-transparent hover:bg-surface-2')}
                  >
                    <Avatar src={b.avatarUrl} name={b.name} size="md" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] leading-5 font-medium" title={b.name}>
                        {b.name}
                      </span>
                      <span className="flex items-center gap-1.5 text-xs leading-4 text-muted">
                        <StatusDot status={b.status} className="size-1.5" /> {pluralize(b.flowCount, 'flow')}
                      </span>
                    </span>
                    <span className={cn('flex size-4 shrink-0 items-center justify-center rounded-full border', active ? 'border-accent bg-accent text-accent-fg' : 'border-border-strong')} aria-hidden>
                      {active && <Check className="size-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <NewBotDialog open={newBot} onOpenChange={setNewBot} />
    </>
  );
}

function BlocksUsed({ types }: { types: string[] }) {
  const rows = useMemo(
    () =>
      types
        .map((t) => {
          const def = getBlock(t);
          return { type: t, label: def?.label ?? t, icon: def?.icon, category: CATEGORIES.find((c) => c.id === def?.category)?.label ?? 'Other', kind: def?.kind };
        })
        .sort((a, b) => (a.kind === 'trigger' ? -1 : b.kind === 'trigger' ? 1 : a.category.localeCompare(b.category) || a.label.localeCompare(b.label))),
    [types],
  );
  if (!rows.length) return <p className="text-[13px] text-muted">No blocks.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.type} className="flex items-center gap-2.5 text-[13px] leading-5">
          <BlockIcon name={r.icon} className="size-4 shrink-0 text-muted" aria-hidden />
          <span className="min-w-0 flex-1">{r.label}</span>
          <span className="shrink-0 text-xs text-muted">{r.category}</span>
        </li>
      ))}
    </ul>
  );
}

export default function MarketplaceItemPage() {
  const { itemId = '' } = useParams();
  const user = useUser();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const item = useQuery({ queryKey: qk.marketplaceItem(itemId), queryFn: () => api.marketplace.get(itemId) });
  const it = item.data;
  useDocumentTitle(it?.name ?? 'Marketplace');
  const [installOpen, setInstallOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const isAuthor = !!it && it.author.id === user.id;

  useEffect(() => {
    if (isAuthor && params.get('edit') === '1') {
      setEditOpen(true);
      setParams({}, { replace: true });
    }
  }, [isAuthor, params, setParams]);

  const like = useMutation({
    mutationFn: () => api.marketplace.like(itemId),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: qk.marketplaceItem(itemId) });
      const prev = qc.getQueryData<MarketplaceItem>(qk.marketplaceItem(itemId));
      if (prev) qc.setQueryData<MarketplaceItem>(qk.marketplaceItem(itemId), { ...prev, likedByMe: !prev.likedByMe, likes: prev.likes + (prev.likedByMe ? -1 : 1) });
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.marketplaceItem(itemId), ctx.prev);
      toast.error("Couldn't update like", { description: e.message });
    },
    onSuccess: ({ liked, likes }) => {
      qc.setQueryData<MarketplaceItem>(qk.marketplaceItem(itemId), (x) => (x ? { ...x, likedByMe: liked, likes } : x));
      qc.invalidateQueries({ queryKey: ['marketplace'], refetchType: 'none' });
    },
  });

  if (item.isPending) {
    return (
      <PageContainer>
        <div aria-busy="true" aria-label="Loading listing">
          <Skeleton className="h-4 w-24" />
          <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex-1 space-y-3">
              <Skeleton className="h-8 w-72 max-w-full" />
              <Skeleton className="h-4 w-full max-w-lg" />
              <Skeleton className="h-4 w-56" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-9 w-16 rounded-lg" />
              <Skeleton className="h-9 w-32 rounded-lg" />
            </div>
          </div>
          <div className={cn(DETAIL_GRID, 'mt-8')}>
            <Skeleton className="h-[420px] rounded-xl" />
            <Skeleton className="h-72 rounded-xl" />
          </div>
        </div>
      </PageContainer>
    );
  }
  if (item.error || !it) {
    const nf = item.error instanceof ApiError && item.error.status === 404;
    return (
      <PageContainer className="max-w-xl py-16">
        <ErrorState title={nf ? 'Listing not found' : "Couldn't load listing"} error={nf ? 'It may have been removed by its author.' : item.error} onRetry={nf ? undefined : () => item.refetch()} className="pb-6" />
        <div className="text-center">
          <Link to="/app/marketplace" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
            <ArrowLeft /> Back to marketplace
          </Link>
        </div>
      </PageContainer>
    );
  }

  const details: [string, React.ReactNode][] = [
    ['Trigger', blockLabel(it.triggerType)],
    ['Version', `v${it.version}`],
    ['Installs', formatNumber(it.installs)],
    ['Likes', formatNumber(it.likes)],
    ['Updated', <span title={absoluteTime(it.updatedAt)}>{relativeTime(it.updatedAt)}</span>],
    ['Published', <span title={absoluteTime(it.createdAt)}>{relativeTime(it.createdAt)}</span>],
  ];

  return (
    <PageContainer>
      <Link to="/app/marketplace" className="inline-flex h-6 items-center gap-1 rounded-md text-[13px] text-muted transition-colors hover:text-fg">
        <ArrowLeft className="size-3.5" aria-hidden /> Marketplace
      </Link>

      {/* Header: title, one-line description, author — actions on the right, Install is the one primary. */}
      <div className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[28px] leading-9 font-semibold tracking-tight break-words">{it.name}</h1>
          {it.description && <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{it.description}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted">
            <span className="flex min-w-0 items-center gap-2">
              <Avatar src={it.author.avatarUrl} name={it.author.username} size="xs" round />
              <span className="truncate text-fg" title={it.author.username}>
                {it.author.username}
              </span>
            </span>
            {it.tags.map((t) => (
              <Link key={t} to={`/app/marketplace?tag=${encodeURIComponent(t)}`} className="rounded-sm transition-colors hover:text-fg">
                #{t}
              </Link>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="primary" onClick={() => setInstallOpen(true)} className="order-first sm:order-last">
            <Download /> Install to bot
          </Button>
          <Button variant="secondary" onClick={() => like.mutate()} aria-pressed={it.likedByMe} aria-label={it.likedByMe ? `Unlike (${it.likes} likes)` : `Like (${it.likes} likes)`}>
            <Heart className={cn(it.likedByMe && 'fill-danger text-danger')} />
            <span className="tabular-nums">{formatNumber(it.likes)}</span>
          </Button>
          {isAuthor && (
            <Menu modal={false}>
              <MenuTrigger asChild>
                <Button variant="secondary" size="icon" className="size-9" aria-label="Listing actions">
                  <MoreHorizontal />
                </Button>
              </MenuTrigger>
              <MenuContent>
                <MenuItem onSelect={() => setEditOpen(true)}>
                  <Pencil /> Edit listing
                </MenuItem>
                <MenuSeparator />
                <MenuItem danger onSelect={() => setDeleteOpen(true)}>
                  <Trash2 /> Delete
                </MenuItem>
              </MenuContent>
            </Menu>
          )}
        </div>
      </div>

      <div className={cn(DETAIL_GRID, 'mt-8')}>
        <div className="min-w-0 space-y-8">
          <Card className="overflow-hidden">
            <div className="h-[420px] bg-bg" role="group" aria-label="Flow preview (read-only)">
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center">
                    <Spinner />
                  </div>
                }
              >
                <FlowPreview graph={it.graph} className="h-full w-full" />
              </Suspense>
            </div>
          </Card>
          <section aria-labelledby="readme-title">
            <h2 id="readme-title" className="mb-3 text-sm font-semibold">
              Readme
            </h2>
            {it.readme.trim() ? <Markdown className="max-w-2xl">{it.readme}</Markdown> : <p className="text-[13px] text-muted">The author hasn’t written a readme.</p>}
          </section>
        </div>

        {/* One quiet meta panel: details, then the blocks the flow uses. */}
        <aside>
          <Card className="p-5 lg:sticky lg:top-6">
            <h2 className="text-sm font-semibold">Details</h2>
            <dl className="mt-3 space-y-2 text-[13px] leading-5">
              {details.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            <h2 className="mt-5 border-t border-border pt-5 text-sm font-semibold">
              Blocks used <span className="ml-1 font-normal text-muted tabular-nums">{it.blockTypes.length}</span>
            </h2>
            <div className="mt-3">
              <BlocksUsed types={it.blockTypes} />
            </div>
          </Card>
        </aside>
      </div>

      <InstallDialog item={it} open={installOpen} onOpenChange={setInstallOpen} />
      {isAuthor && <ListingDialog mode="edit" item={it} open={editOpen} onOpenChange={setEditOpen} />}
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete “${it.name}”?`}
        description="The listing is removed from the marketplace. Installed copies keep working."
        onConfirm={async () => {
          try {
            await api.marketplace.remove(it.id);
          } catch (e) {
            toast.error("Couldn't delete", { description: (e as Error).message });
            throw e;
          }
          qc.removeQueries({ queryKey: qk.marketplaceItem(it.id) });
          qc.invalidateQueries({ queryKey: ['marketplace'] });
          toast.success('Listing deleted');
          navigate('/app/marketplace?tab=mine', { replace: true });
        }}
      />
    </PageContainer>
  );
}
