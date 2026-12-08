import { useState } from 'react';
import { initials } from '@/lib/format';
import { cn } from '@/lib/cn';

const sizes = {
  xs: 'size-5 text-[10px] rounded-md',
  sm: 'size-6 text-[10px] rounded-md',
  md: 'size-8 text-xs rounded-lg',
  lg: 'size-10 text-sm rounded-lg',
  xl: 'size-14 text-base rounded-xl',
} as const;

export function Avatar({ src, name, size = 'md', round, className }: { src?: string | null; name: string; size?: keyof typeof sizes; round?: boolean; className?: string }) {
  const [failed, setFailed] = useState(false);
  const cls = cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-border bg-surface-3 font-medium text-muted select-none', sizes[size], round && 'rounded-full', className);
  if (src && !failed) {
    return (
      <span className={cls}>
        <img src={src} alt="" className="size-full object-cover" onError={() => setFailed(true)} loading="lazy" />
      </span>
    );
  }
  return (
    <span className={cls} aria-hidden>
      {initials(name)}
    </span>
  );
}
