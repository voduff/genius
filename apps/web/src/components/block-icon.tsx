import { icons, Box, type LucideProps } from 'lucide-react';
import { getBlock } from '@genius/shared';
import { cn } from '@/lib/cn';

/** Renders a lucide icon by PascalCase name, falling back to a neutral box. */
export function BlockIcon({ name, ...props }: { name: string | null | undefined } & Omit<LucideProps, 'name'>) {
  const Icon = (name && (icons as Record<string, React.ComponentType<LucideProps>>)[name]) || Box;
  return <Icon {...props} />;
}

/** Icon for a block type from the catalog. */
export function BlockTypeIcon({ block, ...props }: { block: string | null | undefined } & Omit<LucideProps, 'type'>) {
  return <BlockIcon name={block ? getBlock(block)?.icon : undefined} {...props} />;
}

export function blockLabel(type: string | null | undefined): string {
  if (!type) return 'No trigger';
  return getBlock(type)?.label ?? type.split('.').pop()!.replace(/_/g, ' ');
}

/** Small chip: icon + block label. */
export function BlockChip({ type, className }: { type: string | null | undefined; className?: string }) {
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-md bg-surface-2 px-2 text-xs font-medium whitespace-nowrap text-muted', className)}>
      <BlockTypeIcon block={type} className="size-3.5 shrink-0" aria-hidden />
      {blockLabel(type)}
    </span>
  );
}

/** Square icon tile used in lists. */
export function BlockTile({ type, className }: { type: string | null | undefined; className?: string }) {
  return (
    <div className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted', className)} title={blockLabel(type)}>
      <BlockTypeIcon block={type} className="size-4" aria-hidden />
    </div>
  );
}
