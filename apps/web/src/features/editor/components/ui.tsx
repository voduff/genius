import { forwardRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/cn';

/*
 * Editor-local building blocks. One vocabulary for every floating surface of the editor:
 *   panel  → rounded-xl, bg-surface, 1px border, soft shadow (ge-panel)
 *   row    → 32px, rounded-md, hover/active = bg-surface-2
 *   icon button → 32px (28px inside dense rows), ghost, tooltip with shortcut
 */

/** Floating surface (palette, inspector, toolbar, popovers, menus). */
export const panelCls = 'ge-panel rounded-xl border border-border bg-surface text-fg';

/** 32px interactive row inside a panel. */
export const rowCls = 'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-fg outline-none transition-colors duration-150 select-none';

/** Quiet section label inside panels. */
export const sectionLabelCls = 'px-2 text-[11px] font-medium text-muted';

/** Keyboard hint, rendered as plain quiet text (no boxed kbd inside tooltips/menus). */
export function Shortcut({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('font-sans text-[11px] tracking-wide text-muted tabular-nums', className)}>{children}</span>;
}

const tipCls = 'ge-pop ge-panel z-[80] rounded-md border border-border bg-surface-2 px-2 py-1 text-xs text-fg';

/** Tooltip with an optional shortcut. */
export function Tip({ label, shortcut, side = 'top', children, delay = 300 }: { label: ReactNode; shortcut?: string; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactNode; delay?: number }) {
  return (
    <TooltipPrimitive.Root delayDuration={delay}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content side={side} sideOffset={8} collisionPadding={8} className={tipCls}>
          <span className="flex items-center gap-2">
            {label}
            {shortcut && <Shortcut>{shortcut}</Shortcut>}
          </span>
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

/** Richer hover card (block descriptions in the palette). Opens after ~300ms, to the side. */
export function HoverInfo({ content, side = 'right', children, delay = 300 }: { content: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactNode; delay?: number }) {
  return (
    <TooltipPrimitive.Root delayDuration={delay} disableHoverableContent>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content side={side} sideOffset={14} align="start" collisionPadding={12} className={cn(panelCls, 'ge-pop z-[80] w-60 rounded-lg p-3')}>
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  shortcut?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  active?: boolean;
  size?: 'md' | 'sm';
  /** Skip the tooltip (when the button sits inside another trigger that already explains it). */
  noTip?: boolean;
}

/** Ghost icon button with tooltip (+ shortcut). 32px by default. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton({ label, shortcut, side = 'top', active, size = 'md', noTip, className, children, ...props }, ref) {
  const btn = (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg disabled:pointer-events-none disabled:opacity-40 data-[state=open]:bg-surface-2 data-[state=open]:text-fg [&_svg]:size-4',
        size === 'md' ? 'size-8' : 'size-7 rounded-md',
        active && 'bg-surface-2 text-fg',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
  if (noTip) return btn;
  return (
    <Tip label={label} shortcut={shortcut} side={side}>
      {btn}
    </Tip>
  );
});

/** Thin vertical separator between toolbar groups. */
export function Divider({ className }: { className?: string }) {
  return <span aria-hidden className={cn('mx-1 h-4 w-px shrink-0 bg-border', className)} />;
}

/** Collapsed-by-default section used in the inspector body ("Advanced", "Outputs · 3"). */
export function Disclosure({
  title,
  meta,
  children,
  defaultOpen = false,
  open: controlled,
  onOpenChange,
  className,
}: {
  title: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  const [inner, setInner] = useState(defaultOpen);
  const open = controlled ?? inner;
  const toggle = () => {
    setInner(!open);
    onOpenChange?.(!open);
  };
  return (
    <div className={className}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="-mx-2 flex h-8 w-[calc(100%+16px)] items-center gap-1.5 rounded-md px-2 text-left text-[12.5px] font-medium text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
      >
        <ChevronRight className={cn('size-3.5 shrink-0 transition-transform duration-150', open && 'rotate-90')} />
        <span className="flex-1">{title}</span>
        {meta}
      </button>
      {open && <div className="pt-2">{children}</div>}
    </div>
  );
}
