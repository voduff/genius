import type { BotStatus } from '@genius/shared';
import { cn } from '@/lib/cn';

const label: Record<BotStatus, string> = { running: 'Online', starting: 'Starting', stopped: 'Offline', error: 'Error' };

const dot: Record<BotStatus, string> = {
  running: 'bg-success',
  starting: 'bg-warning',
  stopped: 'bg-subtle',
  error: 'bg-danger',
};

export function statusLabel(s: BotStatus) {
  return label[s] ?? s;
}

export function StatusDot({ status, className }: { status: BotStatus; className?: string }) {
  return (
    <span className={cn('relative inline-flex size-2 shrink-0', className)} role="img" aria-label={label[status]}>
      {status === 'starting' && <span className={cn('absolute inset-0 animate-ping rounded-full opacity-60', dot[status])} />}
      <span className={cn('relative inline-flex size-full rounded-full', dot[status])} />
    </span>
  );
}

/** Status is the one place colour is used in the chrome: green running, amber starting, red error. */
export function StatusPill({ status, className }: { status: BotStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
        status === 'running' && 'bg-success/10 text-success',
        status === 'starting' && 'bg-warning/10 text-warning',
        status === 'error' && 'bg-danger/10 text-danger',
        status === 'stopped' && 'bg-surface-2 text-muted',
        className,
      )}
    >
      <StatusDot status={status} className="size-1.5" />
      {label[status]}
    </span>
  );
}
