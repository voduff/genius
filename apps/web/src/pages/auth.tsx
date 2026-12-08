import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Field, Input } from '@/components/ui';
import { LogoMark } from '@/components/logo';
import { api, ApiError, qk } from '@/lib/api';
import { safeNext } from '@/app/guards';
import { useDocumentTitle } from '@/lib/hooks';

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-12">
      <div className="pointer-events-none absolute inset-0 bg-grid [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]" aria-hidden />
      <div className="relative w-full max-w-sm animate-rise">
        <Link to="/" className="mx-auto mb-8 flex w-fit items-center gap-2 rounded-md text-sm font-semibold tracking-tight">
          <LogoMark />
          Genius
        </Link>
        <div className="rounded-xl border border-border bg-surface p-6 shadow-xl shadow-black/5 sm:p-8 dark:shadow-black/40">
          <div className="mb-6 space-y-1 text-center">
            <h1 className="text-xl leading-7 font-semibold tracking-tight">{title}</h1>
            <p className="text-sm text-muted">{subtitle}</p>
          </div>
          {children}
        </div>
        <p className="mt-6 text-center text-sm text-muted">{footer}</p>
      </div>
    </main>
  );
}

function useAuthMutation<T>(fn: (b: T) => Promise<{ user: import('@genius/shared').User }>) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return useMutation({
    mutationFn: fn,
    onSuccess: ({ user }) => {
      qc.setQueryData(qk.me, user);
      navigate(safeNext(params.get('next')), { replace: true });
    },
  });
}

function FormError({ error }: { error: Error | null }) {
  if (!error) return null;
  if (error instanceof ApiError && error.fields && Object.keys(error.fields).length) return null;
  return (
    <p className="text-[13px] leading-5 text-danger" role="alert">
      {error.message}
    </p>
  );
}

export function LoginPage() {
  useDocumentTitle('Log in');
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const m = useAuthMutation(api.auth.login);
  const f = m.error instanceof ApiError ? m.error.fields : undefined;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    m.mutate({ email: email.trim(), password });
  };
  const next = params.get('next');
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Log in to manage your bots."
      footer={
        <>
          New to Genius?{' '}
          <Link to={`/register${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-medium text-fg hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email" error={f?.email}>
          <Input className="h-10" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required aria-invalid={!!f?.email} placeholder="you@example.com" />
        </Field>
        <Field label="Password" error={f?.password}>
          <Input className="h-10" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required aria-invalid={!!f?.password} />
        </Field>
        <FormError error={m.error} />
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={m.isPending} disabled={!email || !password}>
          Log in
        </Button>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  useDocumentTitle('Create account');
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const m = useAuthMutation(api.auth.register);
  const f = m.error instanceof ApiError ? m.error.fields : undefined;
  const tooShort = password.length > 0 && password.length < 8;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    m.mutate({ email: email.trim(), username: username.trim(), password });
  };
  const next = params.get('next');
  return (
    <AuthShell
      title="Create your account"
      subtitle="Build and host your first bot in minutes."
      footer={
        <>
          Already have an account?{' '}
          <Link to={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-medium text-fg hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email" error={f?.email}>
          <Input className="h-10" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus aria-invalid={!!f?.email} placeholder="you@example.com" />
        </Field>
        <Field label="Username" error={f?.username}>
          <Input className="h-10" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} aria-invalid={!!f?.username} placeholder="botsmith" maxLength={32} />
        </Field>
        <Field label="Password" error={f?.password ?? (tooShort ? 'At least 8 characters.' : undefined)} help="At least 8 characters.">
          <Input className="h-10" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!f?.password || tooShort} />
        </Field>
        <FormError error={m.error} />
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={m.isPending} disabled={!email || !username || !password}>
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
