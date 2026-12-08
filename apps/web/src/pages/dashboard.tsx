import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bot as BotIcon, Play, Plus, Square } from 'lucide-react';
import type { Bot } from '@genius/shared';
import { Button, EmptyState, Skeleton, Tooltip } from '@/components/ui';
import { Avatar } from '@/components/avatar';
import { StatusDot, statusLabel } from '@/components/status';
import { ErrorState, PageHeader, SectionHeader, Stat, StatGroup, StatSkeleton } from '@/components/page';
import { NewBotDialog } from '@/components/new-bot-dialog';
import { PageContainer } from '@/app/app-layout';
import { api, qk } from '@/lib/api';
import { useUser } from '@/lib/auth';
import { useBotAction, useBots } from '@/lib/bots';
import { absoluteTime, formatNumber, pluralize, relativeTime } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import { cn } from '@/lib/cn';

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Working late';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

const cardGrid = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3';

function BotCard({ bot }: { bot: Bot }) {
  const action = useBotAction();
  const active = bot.status === 'running' || bot.status === 'starting';
  const busy = action.isPending;
  const toggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    action.mutate({ botId: bot.id, action: active ? 'stop' : 'start', name: bot.name });
  };
  return (
    <article className="group relative flex flex-col rounded-xl border border-border bg-surface p-4 transition-colors duration-150 ease-out focus-within:border-border-strong hover:border-border-strong">
      <div className="flex items-center gap-3">
        <Avatar src={bot.avatarUrl} name={bot.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm leading-5 font-medium">
            <Link to={`/app/bots/${bot.id}`} className="block truncate outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring" title={bot.name}>
              {bot.name}
            </Link>
          </h3>
          <p className="flex items-center gap-1.5 text-[13px] leading-5 text-muted">
            <StatusDot status={bot.status} className="size-1.5" />
            <span className={cn('shrink-0', bot.status === 'error' && 'text-danger', bot.status === 'running' && 'text-fg')}>{statusLabel(bot.status)}</span>
            {bot.discordUsername && <span className="truncate">· @{bot.discordUsername}</span>}
          </p>
        </div>
        {bot.hasToken && (
          <Tooltip content={active ? 'Stop' : 'Start'}>
            <Button variant="ghost" size="icon" onClick={toggle} loading={busy} aria-label={active ? `Stop ${bot.name}` : `Start ${bot.name}`} className="relative z-10 -mr-1">
              {!busy && (active ? <Square className="fill-current !size-3" /> : <Play />)}
            </Button>
          </Tooltip>
        )}
      </div>

      {/* One quiet line for anything that needs attention — no boxes. */}
      {bot.status === 'error' && bot.statusMessage ? (
        <p className="mt-3 line-clamp-2 text-[13px] leading-5 text-muted" title={bot.statusMessage}>
          {bot.statusMessage}
        </p>
      ) : !bot.hasToken ? (
        <p className="mt-3 flex items-center gap-1 text-[13px] leading-5 text-muted">
          Connect a Discord token to go online
          <ArrowRight className="size-3.5 shrink-0 transition-transform duration-150 ease-out group-hover:translate-x-0.5" aria-hidden />
        </p>
      ) : null}

      <div className="mt-auto flex items-center justify-between gap-3 pt-4 text-xs text-muted">
        <span className="tabular-nums">{pluralize(bot.flowCount, 'flow')}</span>
        <span title={absoluteTime(bot.updatedAt)}>Updated {relativeTime(bot.updatedAt)}</span>
      </div>
    </article>
  );
}

function BotCardSkeleton() {
  return (
    <div className="flex flex-col rounded-xl border border-border bg-surface p-4" aria-hidden>
      <div className="flex items-center gap-3">
        <Skeleton className="size-10 rounded-lg" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <div className="flex h-4 items-center justify-between pt-4 box-content">
        <Skeleton className="h-3 w-12" />
        <Skeleton className="h-3 w-24" />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  useDocumentTitle('Dashboard');
  const user = useUser();
  const [newOpen, setNewOpen] = useState(false);
  const bots = useBots();
  const overview = useQuery({ queryKey: qk.overview, queryFn: api.overview, refetchInterval: 60_000 });
  const o = overview.data;
  const hasBots = (bots.data?.length ?? 0) > 0;

  return (
    <PageContainer>
      <PageHeader
        title={`${greeting()}, ${user.username}`}
        description={hasBots ? 'Here’s what your bots are up to.' : 'Build a Discord bot visually and host it here.'}
        actions={
          hasBots ? (
            <Button variant="primary" size="sm" onClick={() => setNewOpen(true)}>
              <Plus /> New bot
            </Button>
          ) : undefined
        }
      />

      {/* Stats only once there is something to count; a brand-new account gets the empty state instead of a row of zeros. */}
      {(bots.isPending || hasBots) && (overview.isPending || o) && (
        <StatGroup className="mt-8" columns={o && o.published > 0 ? 'grid-cols-2 @lg:grid-cols-3 @2xl:grid-cols-5' : 'grid-cols-2 @xl:grid-cols-4'}>
          {overview.isPending || bots.isPending || !o ? (
            Array.from({ length: 4 }).map((_, i) => <StatSkeleton key={i} />)
          ) : (
            <>
              <Stat
                label="Bots online"
                value={
                  <>
                    {formatNumber(o.botsRunning)}
                    <span className="text-base font-normal text-muted"> / {formatNumber(o.bots)}</span>
                  </>
                }
              />
              <Stat label="Flows" value={formatNumber(o.flows)} />
              <Stat label="Runs · 24h" value={formatNumber(o.executions24h)} />
              <Stat label="Errors · 24h" value={formatNumber(o.errors24h)} tone={o.errors24h > 0 ? 'danger' : undefined} />
              {o.published > 0 && <Stat label="Installs" value={formatNumber(o.installsReceived)} hint={`from ${pluralize(o.published, 'listing')}`} />}
            </>
          )}
        </StatGroup>
      )}

      {bots.isPending ? (
        <>
          <SectionHeader className="mt-10 mb-4" title="Bots" />
          <div className={cardGrid}>
            {Array.from({ length: 3 }).map((_, i) => (
              <BotCardSkeleton key={i} />
            ))}
          </div>
        </>
      ) : bots.error ? (
        <ErrorState className="mt-8" title="Couldn’t load your bots" error={bots.error} onRetry={() => bots.refetch()} />
      ) : !hasBots ? (
        <EmptyState
          className="mt-8 py-24"
          icon={<BotIcon />}
          title="No bots yet"
          description="Create a bot, connect its Discord token, and start building commands visually."
          action={
            <Button variant="primary" onClick={() => setNewOpen(true)}>
              <Plus /> Create your first bot
            </Button>
          }
        />
      ) : (
        <>
          <SectionHeader
            className="mt-10 mb-4"
            title={
              <>
                Bots <span className="ml-1 font-normal text-muted tabular-nums">{bots.data.length}</span>
              </>
            }
          />
          <div className={cardGrid}>
            {bots.data.map((b) => (
              <BotCard key={b.id} bot={b} />
            ))}
          </div>
        </>
      )}

      <NewBotDialog open={newOpen} onOpenChange={setNewOpen} />
    </PageContainer>
  );
}
