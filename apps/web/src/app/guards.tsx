import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { Spinner } from '@/components/ui';
import { ErrorState } from '@/components/page';
import { useAuth } from '@/lib/auth';
import { useQueryClient } from '@tanstack/react-query';
import { qk } from '@/lib/api';

export function FullPageSpinner() {
  return (
    <div className="flex h-full min-h-dvh items-center justify-center bg-bg">
      <Spinner className="size-5" />
    </div>
  );
}

export function RequireAuth() {
  const { user, isLoading, error } = useAuth();
  const location = useLocation();
  const qc = useQueryClient();
  if (isLoading) return <FullPageSpinner />;
  if (error && !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <ErrorState title="Couldn't reach the server" error={error} onRetry={() => qc.invalidateQueries({ queryKey: qk.me })} className="w-full max-w-md" />
      </div>
    );
  }
  if (!user) {
    const next = location.pathname + location.search;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <Outlet />;
}

/** Only allow same-origin relative paths as redirect targets. */
export function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/app';
}

export function RedirectIfAuthed() {
  const { user, isLoading } = useAuth();
  const [params] = useSearchParams();
  if (isLoading) return <FullPageSpinner />;
  if (user) return <Navigate to={safeNext(params.get('next'))} replace />;
  return <Outlet />;
}
