import { Suspense } from 'react';
import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, Play, RotateCw, Square, UserPlus } from 'lucide-react';
import type { Bot } from '@genius/shared';
import { Button, buttonClasses, Skeleton, Tooltip } from '@/components/ui';
import { Avatar } from '@/components/avatar';
import { StatusPill } from '@/components/status';
import { ErrorState } from '@/components/page';
import { PAGE_GUTTER, RouteFallback } from './app-layout';
import { inviteUrl, useBot, useBotAction, useBotEvents } from '@/lib/bots';
import { ApiError } from '@/lib/api';
import { useDocumentTitle } from '@/lib/hooks';
import { cn } from '@/lib/cn';

interface BotContext {
  bot: Bot;
  live: boolean;
}

export function useBotContext() {
  return useOutletContext<BotContext>();
}

const TABS = [
  { to: '', label: 'Overview', end: true },
  { to: 'commands', label: 'Commands & Events' },
  { to: 'logs', label: 'Logs' },
  { to: 'database', label: 'Database' },
  { to: 'settings', label: 'Settings' },
];

export function BotControls({ bot, size = 'sm' }: { bot: Bot; size?: 'sm' | 'xs' }) {
  const action = useBotAction();
  const pending = action.isPending ? action.variables?.action : undefined;
  const active = bot.status === 'running' || bot.status === 'starting';
  const run = (a: 'start' | 'stop' | 'restart') => action.mutate({ botId: bot.id, action: a, name: bot.name });

  if (!active) {
    // Start is the primary action of a stopped bot — but only once it can actually start.
    if (!bot.hasToken) {
      return (
        <Tooltip content="Connect a bot token first">
          <span tabIndex={0} className="inline-flex rounded-lg">
            <Button size={size} variant="secondary" disabled>
              <Play /> Start
            </Button>
          </span>
        </Tooltip>
      );
    }
    return (
      <Button size={size} variant="primary" onClick={() => run('start')} loading={pending === 'start'} disabled={action.isPending}>
        {pending !== 'start' && <Play />} Start
      </Button>
    );
  }
  return (
    <>
      <Button size={size} variant="secondary" onClick={() => run('restart')} loading={pending === 'restart'} disabled={action.isPending}>
        {pending !== 'restart' && <RotateCw />} Restart
      </Button>
      <Button size={size} variant="secondary" onClick={() => run('stop')} loading={pending === 'stop'} disabled={action.isPending}>
        {pending !== 'stop' && <Square className="fill-current !size-3" />} Stop
      </Button>
    </>
  );
}

export function InviteButton({ bot, size = 'sm' }: { bot: Bot; size?: 'sm' | 'xs' }) {
  if (!bot.applicationId) {
    return (
      <Tooltip content="Connect a bot token to get an invite link">
        <span tabIndex={0} className="inline-flex rounded-lg">
          <Button size={size} variant="ghost" disabled>
            <UserPlus /> Invite to server
          </Button>
        </span>
      </Tooltip>
    );
  }
  return (
    <a className={buttonClasses({ size, variant: 'ghost' })} href={inviteUrl(bot.applicationId)} target="_blank" rel="noreferrer">
      <UserPlus /> Invite to server
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function HeaderSkeleton() {
  return (
    <div className="flex flex-1 flex-col" aria-busy="true" aria-label="Loading bot">
      <div className="border-b border-border">
        <div className={cn(PAGE_GUTTER, 'pt-6')}>
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-lg" />
            <div className="space-y-2">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
          </div>
          <div className="mt-5 flex h-10 items-start gap-6 pt-1">
            {['w-16', 'w-32', 'w-10', 'w-16', 'w-14'].map((w, i) => (
              <Skeleton key={i} className={cn('h-4', w)} />
            ))}
          </div>
        </div>
      </div>
      <div className={cn(PAGE_GUTTER, 'py-6 md:py-8')}>
        <Skeleton className="h-40 rounded-xl" />
      </div>
    </div>
  );
}

export function BotLayout() {
  const { botId = '' } = useParams();
  const { data: bot, error, isPending, refetch } = useBot(botId);
  const { connected } = useBotEvents(bot ? botId : undefined);
  useDocumentTitle(bot?.name);

  if (isPending) return <HeaderSkeleton />;

  if (error || !bot) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-16">
        <ErrorState title={notFound ? 'Bot not found' : "Couldn't load bot"} error={notFound ? 'It may have been deleted, or you don’t have access.' : error} onRetry={notFound ? undefined : () => refetch()} className="pb-6" />
        <div className="text-center">
          <Link to="/app" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
            <ArrowLeft /> Back to dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="border-b border-border">
        <div className={cn(PAGE_GUTTER, 'pt-4 md:pt-6')}>
          <Link to="/app" className="mb-3 inline-flex h-6 items-center gap-1 rounded-md text-[13px] text-muted hover:text-fg md:hidden">
            <ArrowLeft className="size-3.5" /> Dashboard
          </Link>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar src={bot.avatarUrl} name={bot.name} size="lg" />
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <h1 className="truncate text-xl leading-7 font-semibold tracking-tight" title={bot.name}>
                    {bot.name}
                  </h1>
                  <StatusPill status={bot.status} />
                </div>
                <p className="flex min-w-0 items-center gap-2 text-[13px] leading-5 text-muted">
                  {bot.discordUsername ? (
                    <>
                      <span className="truncate">@{bot.discordUsername}</span>
                      {bot.applicationId && <span className="hidden shrink-0 font-mono text-xs sm:inline">{bot.applicationId}</span>}
                    </>
                  ) : (
                    'No Discord token connected'
                  )}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {bot.hasToken && <InviteButton bot={bot} />}
              <BotControls bot={bot} />
            </div>
          </div>

          <nav className="no-scrollbar -mx-2 mt-4 flex overflow-x-auto md:mt-5" aria-label="Bot sections">
            {TABS.map((t) => (
              <NavLink
                key={t.label}
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  cn(
                    'relative flex h-10 shrink-0 items-center px-2 text-[13px] whitespace-nowrap transition-colors duration-150 ease-out after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full',
                    isActive ? 'font-medium text-fg after:bg-fg' : 'text-muted hover:text-fg',
                  )
                }
              >
                {t.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </div>
      <div className={cn(PAGE_GUTTER, 'flex flex-1 flex-col py-6 md:py-8')}>
        <Suspense fallback={<RouteFallback />}>
          <Outlet context={{ bot, live: connected } satisfies BotContext} />
        </Suspense>
      </div>
    </div>
  );
}
