import type { ReactNode } from 'react';
import * as D from '@radix-ui/react-dialog';
import { cn } from '@/lib/cn';

/** Side sheet (used for the mobile sidebar). */
export function Sheet({ open, onOpenChange, children, side = 'left', className, title = 'Navigation' }: { open: boolean; onOpenChange: (o: boolean) => void; children: ReactNode; side?: 'left' | 'right'; className?: string; title?: string }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 animate-fade bg-black/30 dark:bg-black/60" />
        <D.Content
          className={cn(
            'fixed inset-y-0 z-50 flex w-72 max-w-[85vw] flex-col border-border bg-surface shadow-xl focus:outline-none',
            side === 'left' ? 'left-0 border-r data-[state=open]:animate-[sheet-in-left_180ms_ease-out]' : 'right-0 border-l data-[state=open]:animate-[sheet-in-right_180ms_ease-out]',
            className,
          )}
        >
          <D.Title className="sr-only">{title}</D.Title>
          <D.Description className="sr-only">{title}</D.Description>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
