import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Download, Heart } from 'lucide-react';
import type { MarketplaceItemSummary } from '@genius/shared';
import { Skeleton } from '@/components/ui';
import { Avatar } from './avatar';
import { BlockChip } from './block-icon';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/cn';

/**
 * Listing card. Fixed anatomy so every card in a row is the same height:
 * trigger chip · name · 2-line description · one row of tags · author / likes / installs.
 */
export function MarketplaceCard({ item, to, actions, className }: { item: MarketplaceItemSummary; to: string; actions?: ReactNode; className?: string }) {
  return (
    <article className={cn('group relative flex flex-col rounded-xl border border-border bg-surface p-4 transition-colors duration-150 ease-out focus-within:border-border-strong hover:border-border-strong', className)}>
      <div className="flex h-6 items-center justify-between gap-2">
        <BlockChip type={item.triggerType} />
        {actions && <div className="relative z-10 -mr-1.5 flex items-center">{actions}</div>}
      </div>
      <h3 className="mt-3 text-sm leading-5 font-medium">
        <Link to={to} className="line-clamp-1 break-all outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring" title={item.name}>
          {item.name}
        </Link>
      </h3>
      <p className="mt-1 line-clamp-2 h-10 text-[13px] leading-5 text-muted">{item.description || 'No description.'}</p>
      <p className="mt-3 h-4 truncate text-xs leading-4 text-muted" title={item.tags.length ? item.tags.map((t) => `#${t}`).join(' ') : undefined}>
        {item.tags.slice(0, 3).map((t) => (
          <span key={t} className="mr-2">
            #{t}
          </span>
        ))}
      </p>
      <div className="mt-4 flex items-center gap-4 text-xs text-muted">
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <Avatar src={item.author.avatarUrl} name={item.author.username} size="xs" round />
          <span className="truncate" title={item.author.username}>
            {item.author.username}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 tabular-nums" title={`${formatNumber(item.likes)} likes`}>
          <Heart className={cn('size-3.5', item.likedByMe && 'fill-danger text-danger')} aria-hidden />
          {formatNumber(item.likes)}
          <span className="sr-only"> likes</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 tabular-nums" title={`${formatNumber(item.installs)} installs`}>
          <Download className="size-3.5" aria-hidden />
          {formatNumber(item.installs)}
          <span className="sr-only"> installs</span>
        </span>
      </div>
    </article>
  );
}

export function MarketplaceCardSkeleton() {
  return (
    <div className="flex flex-col rounded-xl border border-border bg-surface p-4" aria-hidden>
      <Skeleton className="h-6 w-28" />
      <Skeleton className="mt-4 h-4 w-2/3" />
      <div className="mt-1 flex h-10 flex-col justify-center gap-1.5">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-4/5" />
      </div>
      <div className="mt-3 flex h-4 items-center">
        <Skeleton className="h-3 w-24" />
      </div>
      <div className="mt-4 flex h-5 items-center gap-4">
        <Skeleton className="h-4 flex-1" />
        <Skeleton className="h-4 w-8" />
        <Skeleton className="h-4 w-8" />
      </div>
    </div>
  );
}
