import type { ComponentPropsWithoutRef } from 'react';
import * as P from '@radix-ui/react-popover';
import { cn } from '@/lib/cn';
import { panelCls } from './ui';

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export const PopoverAnchor = P.Anchor;
export const PopoverClose = P.Close;

export function PopoverContent({ className, align = 'start', sideOffset = 8, children, ...props }: ComponentPropsWithoutRef<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content
        align={align}
        sideOffset={sideOffset}
        collisionPadding={12}
        className={cn(panelCls, 'ge-pop z-[60] max-h-[var(--radix-popover-content-available-height)] overflow-hidden outline-none', className)}
        {...props}
      >
        {children}
      </P.Content>
    </P.Portal>
  );
}
