import { useState, type ComponentProps, type ReactNode } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { cn } from '@/lib/cn';

/*
 * Shared visual vocabulary for the inspector's field editors.
 *  - controls are 32px tall, 8px radius, 1px border on bg-surface
 *  - repeated items sit on a borderless surface step (itemCls) — never a box inside a box
 *  - icon buttons are 28px, add buttons are quiet text buttons with a leading plus
 */

/** Plain <input> chrome matching TemplateInput (32px). */
export const controlCls =
  'h-8 w-full min-w-0 rounded-lg border border-border bg-surface px-2.5 text-[13px] text-fg outline-none transition-colors duration-150 placeholder:text-subtle hover:border-border-strong focus:border-ring';

/** Borderless container for one repeated item (list item, embed field, component row…). */
export const itemCls = 'rounded-lg bg-surface-2/70';

/** Small helper text under a control. */
export const hintCls = 'text-[11.5px] leading-snug text-muted';

/** 28px icon button used for per-item actions (move, duplicate, remove). */
export function IconBtn({ children, title, onClick, disabled, danger, className }: { children: ReactNode; title: string; onClick: () => void; disabled?: boolean; danger?: boolean; className?: string }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors duration-150 hover:bg-surface-3 hover:text-fg disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-3.5',
        danger && 'hover:bg-danger/10 hover:text-danger',
        className,
      )}
    >
      {children}
    </button>
  );
}

/** The one "add another" affordance: quiet, left-aligned, 32px. Forwards extra button props (usable as a popover trigger). */
export function AddButton({ children, icon, className, ...rest }: ComponentProps<'button'> & { icon?: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        '-ml-2 inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5',
        className,
      )}
    >
      {icon ?? <Plus />}
      {children}
    </button>
  );
}

/** Label + control for sub-fields inside composite editors (embed, components). */
export function SubField({ label, children, count, max, className }: { label: string; children: ReactNode; count?: number; max?: number; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-center justify-between text-[12px] font-medium text-muted">
        <span>{label}</span>
        {max !== undefined && count !== undefined && count > max * 0.6 && (
          <span className={cn('font-normal tabular-nums', count > max ? 'text-danger' : 'text-muted')}>
            {count}/{max}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

/** Quiet inline disclosure row (32px) used inside composite editors. */
export function SubSection({ title, children, defaultOpen, hint }: { title: string; children: ReactNode; defaultOpen?: boolean; hint?: ReactNode }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="-mx-1.5 flex h-8 w-[calc(100%+12px)] items-center gap-1.5 rounded-md px-1.5 text-left text-[12.5px] font-medium text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
      >
        <ChevronRight className={cn('size-3.5 shrink-0 transition-transform duration-150', open && 'rotate-90')} />
        <span className="flex-1">{title}</span>
        {hint}
      </button>
      {open && <div className="flex flex-col gap-3 pt-1.5 pb-2">{children}</div>}
    </div>
  );
}

/* ───────── popover internals (pickers, autocomplete) ───────── */

/** Search header of a picker popover (36px). */
export const popSearchCls = 'flex h-9 shrink-0 items-center gap-2 border-b border-border px-3 [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-subtle';
export const popSearchInputCls = 'h-full min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-subtle';
/** One 32px option row inside a popover. Add `data-[selected=true]:bg-surface-2` (cmdk) or `hover:bg-surface-2` as needed. */
export const popRowCls = 'flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-[13px] text-fg outline-none transition-colors duration-100';
/** Group heading inside a popover list. */
export const popHeadingCls = 'px-2 pt-2 pb-1 text-[11px] font-medium text-muted';
/** Same heading look for cmdk groups. */
export const cmdkGroupCls =
  '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted';
/** Empty state inside a popover list. */
export const popEmptyCls = 'px-3 py-6 text-center text-[13px] text-muted';
/** Checkbox glyph used by multi-pick rows. */
export const checkCls = (on: boolean) => cn('flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors duration-100', on ? 'border-fg bg-fg text-bg' : 'border-border-strong');
