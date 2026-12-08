import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * Settings section: title + description on the left, controls on the right (stacked below `lg`).
 * Sections are separated by dividers — wrap them in <SettingsList>. One save affordance per section,
 * passed as `footer`; `hint` sits next to it.
 */
export function SettingsSection({
  title,
  description,
  children,
  footer,
  hint,
  danger,
  className,
  as = 'div',
  onSubmit,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  hint?: ReactNode;
  danger?: boolean;
  className?: string;
  as?: 'div' | 'form';
  onSubmit?: (e: React.FormEvent) => void;
}) {
  const Comp = as as 'form';
  return (
    <Comp onSubmit={onSubmit} className={cn('grid gap-x-12 gap-y-5 py-8 first:pt-0 last:pb-0 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]', className)}>
      <div className="space-y-1">
        <h2 className={cn('text-sm leading-6 font-semibold', danger && 'text-danger')}>{title}</h2>
        {description && <p className="text-[13px] leading-5 text-muted">{description}</p>}
      </div>
      <div className="min-w-0 max-w-2xl space-y-4">
        {children}
        {(footer || hint) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {footer && <div className="flex shrink-0 items-center gap-2">{footer}</div>}
            {hint && <p className="text-xs leading-5 text-muted">{hint}</p>}
          </div>
        )}
      </div>
    </Comp>
  );
}

export function SettingsList({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('divide-y divide-border', className)}>{children}</div>;
}

/** A row inside the danger zone: what it does on the left, the destructive button on the right. */
export function DangerRow({ title, description, action }: { title: ReactNode; description: ReactNode; action: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-[13px] font-medium">{title}</p>
        <p className="mt-0.5 text-[13px] leading-5 text-muted">{description}</p>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}

/** Kept for older call sites. */
export const SettingsCard = SettingsSection;
