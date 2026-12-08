import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, Pencil, Search, Store, Trash2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import type { MarketplaceItemSummary } from '@genius/shared';
import { Button, EmptyState, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Segmented, Select, Skeleton } from '@/components/ui';
import { ErrorState, PageHeader } from '@/components/page';
import { MarketplaceCard, MarketplaceCardSkeleton } from '@/components/marketplace-card';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageContainer } from '@/app/app-layout';
import { api, qk } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { useDebounced, useDocumentTitle } from '@/lib/hooks';
import { cn } from '@/lib/cn';

type Sort = 'popular' | 'new' | 'installs';
type Kind = 'all' | 'command' | 'event';
const PAGE = 24;
const cardGrid = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3';

function useParam<T extends string>(key: string, fallback: T): [T, (v: T) => void] {
  const [params, setParams] = useSearchParams();
  const value = (params.get(key) as T) || fallback;
  const set = (v: T) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (!v || v === fallback) n.delete(key);
        else n.set(key, v);
        return n;
      },
      { replace: true },
    );
  return [value, set];
}

function Browse() {
  const [qParam, setQParam] = useParam<string>('q', '');
  const [tag, setTag] = useParam<string>('tag', '');
  const [sort, setSort] = useParam<Sort>('sort', 'popular');
  const [kind, setKind] = useParam<Kind>('kind', 'all');
  const [, setParams] = useSearchParams();
  const [search, setSearch] = useState(qParam);
  const debounced = useDebounced(search.trim(), 300);
  useEffect(() => {
    if (debounced !== qParam) setQParam(debounced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const tags = useQuery({ queryKey: qk.marketplaceTags, queryFn: api.marketplace.tags, staleTime: 5 * 60_000 });
  const params = { q: qParam || undefined, tag: tag || undefined, sort, kind: kind === 'all' ? undefined : kind };
  const list = useInfiniteQuery({
    queryKey: qk.marketplace({ ...params, paged: true }),
    queryFn: ({ pageParam }) => api.marketplace.list({ ...params, limit: PAGE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total && last.items.length > 0 ? loaded : undefined;
    },
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;
  const filtered = !!(qParam || tag || kind !== 'all');

  const clearFilters = () => {
    setSearch('');
    setParams((p) => {
      const n = new URLSearchParams();
      const t = p.get('tab');
      if (t) n.set('tab', t);
      return n;
    });
  };

  return (
    <>
      {/* Narrow: search on its own row, filters below. Wide: one aligned row. */}
      <div className="@container">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 basis-full @3xl:max-w-sm @3xl:flex-1 @3xl:basis-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search commands, events and tags" className="pr-9 pl-9" aria-label="Search marketplace" />
            {search && (
              <button onClick={() => setSearch('')} className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted transition-colors hit-area hover:bg-surface-2 hover:text-fg" aria-label="Clear search">
                <X className="size-4" />
              </button>
            )}
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 @3xl:flex-none @3xl:ml-auto">
            <Segmented
              value={kind}
              onChange={setKind}
              aria-label="Type"
              className="h-9"
              options={[
                { value: 'all', label: 'All' },
                { value: 'command', label: 'Commands' },
                { value: 'event', label: 'Events' },
              ]}
            />
            <div className="min-w-36 flex-1 @3xl:w-44 @3xl:flex-none">
              <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by">
                <option value="popular">Popular</option>
                <option value="new">Newest</option>
                <option value="installs">Most installed</option>
              </Select>
            </div>
          </div>
        </div>
      </div>

      {/* One scrollable row of tags — never wraps onto a second line. */}
      {tags.data && tags.data.length > 0 && (
        <div className="relative mt-3">
          <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 py-1 [mask-image:linear-gradient(to_right,black_calc(100%-3rem),transparent)]" role="group" aria-label="Filter by tag">
            <TagChip active={!tag} onClick={() => setTag('')}>
              All tags
            </TagChip>
            {tags.data.slice(0, 24).map((t) => (
              <TagChip key={t.tag} active={tag === t.tag} onClick={() => setTag(tag === t.tag ? '' : t.tag)}>
                #{t.tag}
              </TagChip>
            ))}
            <span className="w-10 shrink-0" aria-hidden />
          </div>
        </div>
      )}

      <p className="mt-6 mb-3 text-[13px] text-muted" aria-live="polite">
        {list.isPending ? 'Loading…' : list.error ? '' : `${formatNumber(total)} ${total === 1 ? 'result' : 'results'}`}
      </p>

      {list.error ? (
        <ErrorState title="Couldn’t load the marketplace" error={list.error} onRetry={() => list.refetch()} />
      ) : list.isPending ? (
        <div className={cardGrid}>
          {Array.from({ length: 6 }).map((_, i) => (
            <MarketplaceCardSkeleton key={i} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Store />}
          title={filtered ? 'Nothing matches' : 'The marketplace is empty'}
          description={filtered ? 'Try another search, tag or filter.' : 'Be the first to publish: open the menu on any command or event and choose “Publish to marketplace”.'}
          action={
            filtered ? (
              <Button size="sm" variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className={cardGrid}>
            {items.map((it) => (
              <MarketplaceCard key={it.id} item={it} to={`/app/marketplace/${it.id}`} />
            ))}
          </div>
          {list.hasNextPage && (
            <div className="mt-8 flex justify-center">
              <Button variant="secondary" size="sm" onClick={() => list.fetchNextPage()} loading={list.isFetchingNextPage}>
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function TagChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'relative inline-flex h-7 shrink-0 items-center rounded-full px-3 text-[13px] whitespace-nowrap transition-colors duration-150 ease-out hit-area',
        active ? 'bg-accent font-medium text-accent-fg' : 'bg-surface-2 text-muted hover:bg-surface-3 hover:text-fg',
      )}
    >
      {children}
    </button>
  );
}

function MyListings() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const mine = useQuery({ queryKey: qk.marketplaceMine, queryFn: api.marketplace.mine });
  const [deleting, setDeleting] = useState<MarketplaceItemSummary | null>(null);

  if (mine.error) return <ErrorState title="Couldn’t load your listings" error={mine.error} onRetry={() => mine.refetch()} />;
  if (mine.isPending)
    return (
      <>
        <div className="mb-3 flex h-5 items-center" aria-hidden>
          <Skeleton className="h-3 w-56" />
        </div>
        <div className={cardGrid}>
          {Array.from({ length: 3 }).map((_, i) => (
            <MarketplaceCardSkeleton key={i} />
          ))}
        </div>
      </>
    );
  if (mine.data.length === 0)
    return (
      <EmptyState
        icon={<Upload />}
        title="You haven’t published anything yet"
        description="Open a bot’s Commands & Events, then choose “Publish to marketplace” from a row’s menu."
        action={
          <Button size="sm" variant="secondary" onClick={() => navigate('/app')}>
            Go to your bots
          </Button>
        }
      />
    );

  const totals = mine.data.reduce((a, i) => ({ installs: a.installs + i.installs, likes: a.likes + i.likes }), { installs: 0, likes: 0 });
  return (
    <>
      <p className="mb-3 text-[13px] leading-5 text-muted tabular-nums">
        {mine.data.length} {mine.data.length === 1 ? 'listing' : 'listings'} · {formatNumber(totals.installs)} installs · {formatNumber(totals.likes)} likes
      </p>
      <div className={cardGrid}>
        {mine.data.map((it) => (
          <MarketplaceCard
            key={it.id}
            item={it}
            to={`/app/marketplace/${it.id}`}
            actions={
              <Menu modal={false}>
                <MenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${it.name}`}>
                    <MoreHorizontal />
                  </Button>
                </MenuTrigger>
                <MenuContent>
                  <MenuItem onSelect={() => navigate(`/app/marketplace/${it.id}?edit=1`)}>
                    <Pencil /> Edit listing
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem danger onSelect={() => setDeleting(it)}>
                    <Trash2 /> Delete
                  </MenuItem>
                </MenuContent>
              </Menu>
            }
          />
        ))}
      </div>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete “${deleting?.name ?? ''}”?`}
        description="The listing is removed from the marketplace. Copies people already installed keep working."
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await api.marketplace.remove(deleting.id);
          } catch (e) {
            toast.error("Couldn't delete", { description: (e as Error).message });
            throw e;
          }
          qc.invalidateQueries({ queryKey: ['marketplace'] });
          toast.success('Listing deleted');
        }}
      />
    </>
  );
}

export default function MarketplacePage() {
  useDocumentTitle('Marketplace');
  const [tab, setTab] = useParam<'browse' | 'mine'>('tab', 'browse');
  return (
    <PageContainer>
      <PageHeader
        title="Marketplace"
        description={tab === 'mine' ? 'The commands and events you’ve shared.' : 'Ready-made commands and events from the community. Install one, then tweak it in the editor.'}
        actions={
          <Segmented
            value={tab}
            onChange={setTab}
            aria-label="View"
            options={[
              { value: 'browse', label: 'Browse' },
              { value: 'mine', label: 'My listings' },
            ]}
          />
        }
      />
      <div className="mt-8">{tab === 'mine' ? <MyListings /> : <Browse />}</div>
    </PageContainer>
  );
}
