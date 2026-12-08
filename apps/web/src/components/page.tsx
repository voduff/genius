import type { ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';

/** Page header: the page's only H1, a one-line description, actions on the right. */
export function PageHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between', className)}>
      <div className="min-w-0 space-y-1">
        <h1 className="text-xl leading-7 font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SectionHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-end justify-between gap-4', className)}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Centred, borderless error state with an optional retry. */
export function ErrorState({ error, onRetry, className, title = 'Something went wrong' }: { error?: unknown; onRetry?: () => void; className?: string; title?: string }) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;
  return (
    <div role="alert" className={cn('flex flex-col items-center justify-center px-6 py-16 text-center', className)}>
      <div className="mb-4 flex size-10 items-center justify-center rounded-full bg-danger/10 text-danger">
        <AlertTriangle className="size-5" />
      </div>
      <p className="text-sm font-medium">{title}</p>
      {message && <p className="mt-1 max-w-md text-[13px] leading-5 text-muted">{message}</p>}
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry} className="mt-5">
          <RotateCw /> Try again
        </Button>
      )}
    </div>
  );
}

/**
 * A quiet row of stats separated by hairlines instead of boxed tiles.
 * Columns auto-fit by default so labels never truncate. The group is a container, so `columns`
 * can pin counts by the group's own width (e.g. "grid-cols-2 @2xl:grid-cols-4") rather than the viewport's.
 */
export function StatGroup({ children, className, columns = 'grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))]' }: { children: ReactNode; className?: string; columns?: string }) {
  return (
    <div className={cn('@container', className)}>
      <dl className={cn('grid gap-x-6 gap-y-6', columns)}>{children}</dl>
    </div>
  );
}

export function Stat({ label, value, hint, tone, className }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: 'danger' | 'success' | 'warning'; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1 border-l border-border pl-4', className)}>
      <dt className="text-[13px] leading-5 text-muted">{label}</dt>
      <dd className={cn('text-xl leading-7 font-semibold tracking-tight tabular-nums', tone === 'danger' && 'text-danger', tone === 'success' && 'text-success', tone === 'warning' && 'text-warning')}>{value}</dd>
      {hint && <dd className="text-xs leading-4 text-muted">{hint}</dd>}
    </div>
  );
}

export function StatSkeleton() {
  return (
    <div className="flex flex-col gap-1 border-l border-border pl-4" aria-hidden>
      <div className="flex h-5 items-center">
        <div className="h-3 w-16 animate-pulse rounded-md bg-surface-2" />
      </div>
      <div className="flex h-7 items-center">
        <div className="h-5 w-12 animate-pulse rounded-md bg-surface-2" />
      </div>
    </div>
  );
}

/** StatTile is kept as an alias of Stat for older call sites. */
export const StatTile = Stat;
