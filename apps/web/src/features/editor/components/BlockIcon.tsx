import { Box, icons, type LucideIcon, type LucideProps } from 'lucide-react';

const registry = icons as Record<string, LucideIcon>;

export function getIcon(name?: string | null): LucideIcon {
  return (name && registry[name]) || Box;
}

/** lucide icon by PascalCase name (BlockDef.icon / BlockCategory.icon), falls back to Box. */
export function BlockIcon({ name, ...props }: { name?: string | null } & LucideProps) {
  const Icon = getIcon(name);
  return <Icon {...props} />;
}
