import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, ExternalLink } from 'lucide-react';
import type { Bot } from '@genius/shared';
import { Card, Skeleton } from '@/components/ui';
import { Stat, StatGroup, StatSkeleton } from '@/components/page';
import { LogLine } from '@/components/log-line';
import { TokenForm } from '@/components/token-form';
import { BlockTile } from '@/components/block-icon';
import { useBotContext } from '@/app/bot-layout';
import { api, qk } from '@/lib/api';
import { useBotLogs, useBotStats } from '@/lib/bots';
import { absoluteTime, formatNumber, formatUptime, pluralize, relativeTime } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { cn } from '@/lib/cn';

const inlineLink = 'inline-flex items-center gap-1 rounded-sm font-medium text-fg underline decoration-border-strong underline-offset-4 transition-colors hover:decoration-fg';

type StepState = 'done' | 'current' | 'upcoming';

/** One row of the setup stepper. Done steps collapse, the current step is emphasised, later steps stay quiet. */
function Step({ n, state, title, summary, children, last }: { n: number; state: StepState; title: string; summary?: React.ReactNode; children?: React.ReactNode; last?: boolean }) {
  return (
    <li className={cn('relative flex gap-4', !last && 'pb-8')} aria-current={state === 'current' ? 'step' : undefined}>
      {!last && <span className="absolute top-8 bottom-1 left-[13px] w-px bg-border" aria-hidden />}
      <span
        className={cn(
          'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums',
          state === 'done' && 'bg-surface-2 text-muted',
          state === 'current' && 'bg-accent text-accent-fg',
          state === 'upcoming' && 'border border-border text-muted',
        )}
      >
        {state === 'done' ? <Check className="size-3.5" aria-label="Done" /> : n}
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <h3 className={cn('text-sm leading-5', state === 'current' ? 'font-semibold text-fg' : 'font-medium text-muted')}>{title}</h3>
        {state === 'current' && children && <div className="mt-2 max-w-xl space-y-3 text-[13px] leading-5 text-muted">{children}</div>}
        {state !== 'current' && summary && <p className="mt-0.5 text-[13px] leading-5 text-muted">{summary}</p>}
      </div>
    </li>
  );
}

function Onboarding({ bot }: { bot: Bot }) {
  const done = [bot.hasToken, bot.flowCount > 0, bot.status === 'running'];
  const current = done.findIndex((d) => !d);
  const state = (i: number): StepState => (done[i] ? 'done' : i === current ? 'current' : 'upcoming');
  const remaining = done.filter((d) => !d).length;

  return (
    <section aria-labelledby="setup-title" className="max-w-2xl">
      <h2 id="setup-title" className="text-base font-semibold">
        Get {bot.name} online
      </h2>
      <p className="mt-1 text-[13px] text-muted">
        {remaining === 1 ? 'One step left.' : `${remaining} steps left.`} You only do this once.
      </p>
      <ol className="mt-8">
        <Step n={1} state={state(0)} title="Connect your Discord bot" summary={bot.hasToken ? `Connected as @${bot.discordUsername ?? 'your bot'}.` : undefined}>
          <p>
            In the{' '}
            <a href="https://discord.com/developers/applications" target="_blank" rel="noreferrer" className={inlineLink}>
              Developer Portal <ExternalLink className="size-3" aria-hidden />
            </a>
            , create an application, open its <span className="text-fg">Bot</span> tab, click <span className="text-fg">Reset Token</span> and paste the token here.
          </p>
          <TokenForm bot={bot} submitLabel="Connect" />
        </Step>
        <Step
          n={2}
          state={state(1)}
          title="Build your first command"
          summary={bot.flowCount > 0 ? `${pluralize(bot.flowCount, 'flow')} so far.` : 'Pick a trigger and connect blocks in the editor, or install one from the marketplace.'}
        >
          <p>Pick a trigger and connect blocks in the editor, or install a ready-made command from the marketplace.</p>
          <p>
            <Link to="commands" className={inlineLink}>
              Go to Commands &amp; Events <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </p>
        </Step>
        <Step n={3} state={state(2)} title="Invite it and go online" summary="Invite the bot to a server, then press Start. Genius keeps it online and restarts it if it crashes." last>
          <p>
            Use <span className="text-fg">Invite to server</span> and then <span className="text-fg">Start</span> at the top of this page. Genius keeps the bot online and restarts it if it crashes.
          </p>
          <p>
            Flows that read message content or member events also need the <span className="text-fg">Message Content</span> and <span className="text-fg">Server Members</span> intents, under Bot → Privileged
            Gateway Intents in the Developer Portal.
          </p>
        </Step>
      </ol>
    </section>
  );
}

function PanelHeader({ title, meta, to, linkLabel }: { title: string; meta?: React.ReactNode; to: string; linkLabel: string }) {
  return (
    <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
      <h2 className="flex min-w-0 items-baseline gap-2 text-[13px] font-semibold">
        {title}
        {meta && <span className="truncate font-normal text-muted">{meta}</span>}
      </h2>
      <Link to={to} className="inline-flex shrink-0 items-center gap-1 rounded-sm text-[13px] text-muted transition-colors hover:text-fg">
        {linkLabel} <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </div>
  );
}

const statCols = 'grid-cols-2 @2xl:grid-cols-4';

function LiveStats({ bot, live }: { bot: Bot; live: boolean }) {
  const { data: stats, dataUpdatedAt, isPending } = useBotStats(bot.id, true);
  const now = useNow(1000, true);
  const uptime = stats ? stats.uptimeMs + Math.max(0, now - dataUpdatedAt) : bot.startedAt ? now - new Date(bot.startedAt).getTime() : null;
  const v = (n: number | null | undefined, suffix = '') => (n !== null && n !== undefined ? `${formatNumber(n)}${suffix}` : '—');

  return (
    <section aria-labelledby="live-title">
      <div className="mb-5 flex items-center justify-between gap-4">
        <h2 id="live-title" className="text-sm font-semibold">
          Live
        </h2>
        <span className="flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
          <span className={cn('size-1.5 rounded-full', live ? 'bg-success' : 'bg-subtle')} aria-hidden />
          {live ? 'Updating live' : 'Reconnecting…'}
        </span>
      </div>
      {isPending ? (
        <StatGroup columns={statCols}>
          {Array.from({ length: 8 }).map((_, i) => (
            <StatSkeleton key={i} />
          ))}
        </StatGroup>
      ) : (
        <StatGroup columns={statCols}>
          <Stat label="Uptime" value={formatUptime(uptime)} />
          <Stat label="Servers" value={v(stats?.guildCount)} />
          <Stat label="Users" value={v(stats?.userCount)} />
          <Stat label="Ping" value={v(stats?.pingMs, ' ms')} tone={stats?.pingMs && stats.pingMs > 400 ? 'warning' : undefined} />
          <Stat label="Runs" value={v(stats?.executions)} />
          <Stat label="Errors" value={v(stats?.errors)} tone={stats && stats.errors > 0 ? 'danger' : undefined} />
          <Stat label="Memory" value={v(stats?.memoryMb !== null && stats?.memoryMb !== undefined ? Math.round(stats.memoryMb) : null, ' MB')} />
          <Stat label="Commands" value={v(stats?.commandsRegistered)} />
        </StatGroup>
      )}
    </section>
  );
}

/** Compact stand-in for the stats grid while the bot isn't running — no rows of dashes. */
function OfflineNote({ bot }: { bot: Bot }) {
  const starting = bot.status === 'starting';
  return (
    <section className="flex items-start gap-3 border-l border-border pl-4">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold">{starting ? 'Starting…' : bot.status === 'error' ? 'Stopped after an error' : 'Offline'}</h2>
        <p className="mt-0.5 text-[13px] leading-5 text-muted">
          {starting ? 'Connecting to Discord. Live stats appear in a moment.' : 'Press Start to bring the bot online. Uptime, servers, ping and run counts show up here while it’s running.'}
        </p>
        {bot.status === 'error' && bot.statusMessage && <p className="mt-2 font-mono text-xs leading-5 break-words text-danger">{bot.statusMessage}</p>}
      </div>
    </section>
  );
}

function RecentLogs({ botId, running }: { botId: string; running: boolean }) {
  const { data, isPending } = useBotLogs(botId);
  const recent = data?.slice(-10) ?? [];
  return (
    <Card className="flex min-h-72 flex-col overflow-hidden">
      <PanelHeader title="Recent logs" to="logs" linkLabel="Open console" />
      <div className="flex flex-1 flex-col bg-bg py-2">
        {isPending ? (
          <div className="space-y-2 px-4 py-1" aria-hidden>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex h-5 items-center">
                <Skeleton className={cn('h-3', ['w-3/5', 'w-4/5', 'w-2/3', 'w-11/12', 'w-1/2', 'w-3/4'][i])} />
              </div>
            ))}
          </div>
        ) : recent.length === 0 ? (
          <p className="m-auto px-4 py-8 text-center text-[13px] text-muted">{running ? 'No logs yet. Activity shows up here as it happens.' : 'No logs yet. Start the bot to see activity here.'}</p>
        ) : (
          recent.map((e, i) => <LogLine key={e.id ?? `${e.ts}-${i}`} entry={e} />)
        )}
      </div>
    </Card>
  );
}

function FlowsSummary({ botId }: { botId: string }) {
  const { data: flows, isPending } = useQuery({ queryKey: qk.flows(botId), queryFn: () => api.flows.list(botId) });
  const commands = flows?.filter((f) => f.kind === 'command').length ?? 0;
  const events = flows?.filter((f) => f.kind === 'event').length ?? 0;
  const recent = [...(flows ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  const meta = flows && flows.length > 0 ? [commands > 0 && pluralize(commands, 'command'), events > 0 && pluralize(events, 'event')].filter(Boolean).join(' · ') : undefined;
  return (
    <Card className="flex min-h-72 flex-col overflow-hidden">
      <PanelHeader title="Flows" meta={meta} to="commands" linkLabel="Manage" />
      <div className="flex flex-1 flex-col p-1.5">
        {isPending ? (
          <div aria-hidden>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex h-11 items-center gap-3 px-2.5">
                <Skeleton className="size-7 rounded-md" />
                <Skeleton className="h-3 w-32" />
              </div>
            ))}
          </div>
        ) : recent.length === 0 ? (
          <p className="m-auto px-4 py-8 text-center text-[13px] text-muted">No commands or events yet.</p>
        ) : (
          recent.map((f) => (
            <Link key={f.id} to={`/app/bots/${botId}/flows/${f.id}`} className="flex h-11 items-center gap-3 rounded-lg px-2.5 transition-colors duration-150 ease-out hover:bg-surface-2">
              <BlockTile type={f.triggerType} className="size-7 rounded-md" />
              <span className={cn('min-w-0 flex-1 truncate text-[13px] font-medium', !f.enabled && 'text-muted')} title={f.name}>
                {f.name}
              </span>
              {!f.enabled && <span className="shrink-0 text-xs text-muted">Disabled</span>}
              <span className="shrink-0 text-xs text-muted" title={absoluteTime(f.updatedAt)}>
                {relativeTime(f.updatedAt)}
              </span>
            </Link>
          ))
        )}
      </div>
    </Card>
  );
}

export default function BotOverviewPage() {
  const { bot, live } = useBotContext();
  const running = bot.status === 'running';

  // Until a token is connected there is nothing to report: show only the setup steps.
  if (!bot.hasToken) return <Onboarding bot={bot} />;

  return (
    <div className="space-y-10">
      {bot.flowCount === 0 && <Onboarding bot={bot} />}

      {running ? <LiveStats bot={bot} live={live} /> : <OfflineNote bot={bot} />}

      <section className="grid gap-4 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-3">
          <RecentLogs botId={bot.id} running={running} />
        </div>
        <div className="min-w-0 lg:col-span-2">
          <FlowsSummary botId={bot.id} />
        </div>
      </section>
    </div>
  );
}
