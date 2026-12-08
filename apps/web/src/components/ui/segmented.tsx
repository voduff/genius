import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Optional trailing count. Omit rather than passing 0 — zero counts are noise. */
  count?: number;
}

/** Compact toggle group (filters, sort, view switches). 32px tall at `sm`, 28px at `xs`. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'sm',
  'aria-label': ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SegmentedOption<T>[];
  className?: string;
  size?: 'sm' | 'xs';
  'aria-label'?: string;
}) {
  return (
    <div role="group" aria-label={ariaLabel} className={cn('no-scrollbar inline-flex max-w-full shrink-0 items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5', size === 'sm' ? 'h-8' : 'h-7', className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'relative inline-flex h-full shrink-0 items-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors duration-150 ease-out after:absolute after:inset-x-0 after:-inset-y-0.5 [&_svg]:size-3.5',
              size === 'sm' ? 'px-2.5 text-[13px]' : 'px-2 text-xs',
              active ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg',
            )}
          >
            {o.label}
            {o.count !== undefined && <span className="font-normal text-muted tabular-nums">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
