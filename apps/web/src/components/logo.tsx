import { Link } from 'react-router-dom';
import { cn } from '@/lib/cn';

export function LogoMark({ className }: { className?: string }) {
  return <img src="/logo.svg" alt="" className={cn('size-6 rounded-[6px] ring-1 ring-border', className)} />;
}

export function Logo({ to = '/', className }: { to?: string; className?: string }) {
  return (
    <Link to={to} className={cn('inline-flex items-center gap-2 rounded-md text-sm font-semibold tracking-tight', className)}>
      <LogoMark />
      Genius
    </Link>
  );
}
