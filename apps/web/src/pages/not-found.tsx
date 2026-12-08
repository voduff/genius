import { Link } from 'react-router-dom';
import { buttonClasses } from '@/components/ui';
import { useDocumentTitle } from '@/lib/hooks';
import { cn } from '@/lib/cn';

export default function NotFoundPage({ inApp }: { inApp?: boolean }) {
  useDocumentTitle('Not found');
  return (
    <div className={cn('relative flex flex-col items-center justify-center px-4 text-center', inApp ? 'flex-1 py-24' : 'min-h-dvh')}>
      {!inApp && <div className="pointer-events-none absolute inset-0 bg-grid [mask-image:radial-gradient(ellipse_at_center,black_10%,transparent_65%)]" aria-hidden />}
      <div className="relative">
        <p className="font-mono text-[13px] text-muted">404</p>
        <h1 className="mt-2 text-xl leading-7 font-semibold tracking-tight">This page doesn’t exist</h1>
        <p className="mt-1 text-sm text-muted">The link may be broken, or the page may have moved.</p>
        <div className="mt-6 flex justify-center gap-2">
          <Link to={inApp ? '/app' : '/'} className={buttonClasses({ variant: 'primary', size: inApp ? 'sm' : 'md' })}>
            {inApp ? 'Back to dashboard' : 'Go home'}
          </Link>
        </div>
      </div>
    </div>
  );
}
