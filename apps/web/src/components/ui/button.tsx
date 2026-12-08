import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * One `primary` per view. `secondary` for supporting actions, `ghost` for tertiary / toolbar actions,
 * `outline` for links styled as buttons, `danger` for destructive confirmations.
 */
const variants = {
  primary: 'bg-accent text-accent-fg hover:bg-accent/90 active:bg-accent/80',
  secondary: 'bg-surface-2 text-fg border border-border hover:bg-surface-3 hover:border-border-strong active:bg-surface-3',
  outline: 'border border-border text-fg hover:bg-surface-2 hover:border-border-strong active:bg-surface-3',
  ghost: 'text-muted hover:text-fg hover:bg-surface-2 active:bg-surface-3',
  danger: 'bg-danger/10 text-danger border border-danger/25 hover:bg-danger/15 hover:border-danger/40 active:bg-danger/20',
} as const;

/** Heights: xs 28 (inline), sm 32 (dense), md 36 (default), lg 40 (marketing / auth). */
const sizes = {
  xs: 'relative hit-area h-7 px-2 text-xs gap-1 rounded-md [&_svg]:size-3.5',
  sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-lg',
  md: 'h-9 px-3.5 text-sm gap-2 rounded-lg',
  lg: 'h-10 px-5 text-sm gap-2 rounded-lg',
  icon: 'size-8 rounded-lg',
  'icon-sm': 'relative hit-area size-7 rounded-md',
} as const;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  loading?: boolean;
}

const base =
  'inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-[background-color,border-color,color,opacity] duration-150 ease-out select-none disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0';

/** Button classes for non-button elements (e.g. links styled as buttons). */
export function buttonClasses({ variant = 'secondary', size = 'md', className }: { variant?: keyof typeof variants; size?: keyof typeof sizes; className?: string } = {}) {
  return cn(base, variants[variant], sizes[size], className);
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'secondary', size = 'md', loading, disabled, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(base, variants[variant], sizes[size], className)}
      {...props}
    >
      {loading && <Loader2 className="animate-spin" />}
      {children}
    </button>
  );
});
