import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { LogOut, Moon, Sun } from 'lucide-react';
import type { UpdateMeBody } from '@genius/shared';
import { Button, Field, Input, Segmented } from '@/components/ui';
import { PageHeader } from '@/components/page';
import { SettingsList, SettingsSection } from '@/components/settings-card';
import { Avatar } from '@/components/avatar';
import { PageContainer } from '@/app/app-layout';
import { api, ApiError, qk } from '@/lib/api';
import { useLogout, useUser } from '@/lib/auth';
import { setTheme, useTheme, type Theme } from '@/lib/theme';
import { useDocumentTitle } from '@/lib/hooks';

function useUpdateMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: UpdateMeBody) => api.auth.update(b),
    onSuccess: ({ user }) => qc.setQueryData(qk.me, user),
    onError: (e) => {
      if (!(e instanceof ApiError && e.fields)) toast.error("Couldn't save", { description: e.message });
    },
  });
}
const ferr = (m: { error: Error | null }, k: string) => (m.error instanceof ApiError ? m.error.fields?.[k] : undefined);

function ProfileSection() {
  const user = useUser();
  const [username, setUsername] = useState(user.username);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl ?? '');
  useEffect(() => {
    setUsername(user.username);
    setAvatarUrl(user.avatarUrl ?? '');
  }, [user.username, user.avatarUrl]);
  const m = useUpdateMe();
  const dirty = username.trim() !== user.username || avatarUrl.trim() !== (user.avatarUrl ?? '');
  const canSave = dirty && !!username.trim();
  return (
    <SettingsSection
      as="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) m.mutate({ username: username.trim(), avatarUrl: avatarUrl.trim() || null }, { onSuccess: () => toast.success('Profile updated') });
      }}
      title="Profile"
      description="How you appear on marketplace listings."
      footer={
        <Button type="submit" size="sm" variant={canSave ? 'primary' : 'secondary'} disabled={!canSave} loading={m.isPending}>
          Save
        </Button>
      }
    >
      <div className="flex items-center gap-4">
        <Avatar src={avatarUrl.trim() || null} name={username || user.username} size="xl" round />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium" title={username || user.username}>
            {username || user.username}
          </p>
          <p className="truncate text-[13px] text-muted" title={user.email}>
            {user.email}
          </p>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Username" error={ferr(m, 'username')}>
          <Input value={username} onChange={(e) => setUsername(e.target.value)} maxLength={32} autoComplete="username" aria-invalid={!!ferr(m, 'username')} />
        </Field>
        <Field label="Avatar URL" error={ferr(m, 'avatarUrl')} help="Any public image URL. Leave empty for initials.">
          <Input value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://…" type="url" aria-invalid={!!ferr(m, 'avatarUrl')} />
        </Field>
      </div>
    </SettingsSection>
  );
}

function PasswordSection() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const m = useUpdateMe();
  const mismatch = confirm.length > 0 && next !== confirm;
  const short = next.length > 0 && next.length < 8;
  const valid = !!current && next.length >= 8 && next === confirm;
  return (
    <SettingsSection
      as="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        m.mutate(
          { currentPassword: current, newPassword: next },
          {
            onSuccess: () => {
              toast.success('Password changed');
              setCurrent('');
              setNext('');
              setConfirm('');
            },
          },
        );
      }}
      title="Password"
      description="Use at least 8 characters."
      footer={
        <Button type="submit" size="sm" variant={valid ? 'primary' : 'secondary'} disabled={!valid} loading={m.isPending}>
          Change password
        </Button>
      }
    >
      <Field label="Current password" error={ferr(m, 'currentPassword')} className="max-w-sm">
        <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} aria-invalid={!!ferr(m, 'currentPassword')} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="New password" error={ferr(m, 'newPassword') ?? (short ? 'At least 8 characters.' : undefined)}>
          <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} aria-invalid={short || !!ferr(m, 'newPassword')} />
        </Field>
        <Field label="Confirm new password" error={mismatch ? 'Passwords don’t match.' : undefined}>
          <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={mismatch} />
        </Field>
      </div>
    </SettingsSection>
  );
}

function AppearanceSection() {
  const theme = useTheme();
  return (
    <SettingsSection title="Appearance" description="Saved in this browser only.">
      <Segmented<Theme>
        aria-label="Theme"
        value={theme}
        onChange={setTheme}
        options={[
          {
            value: 'dark',
            label: (
              <>
                <Moon aria-hidden /> Dark
              </>
            ),
          },
          {
            value: 'light',
            label: (
              <>
                <Sun aria-hidden /> Light
              </>
            ),
          },
        ]}
      />
    </SettingsSection>
  );
}

export default function AccountSettingsPage() {
  useDocumentTitle('Settings');
  const logout = useLogout();
  return (
    <PageContainer>
      <PageHeader title="Settings" description="Manage your account and preferences." />
      <SettingsList className="mt-8">
        <ProfileSection />
        <PasswordSection />
        <AppearanceSection />
        <SettingsSection title="Session" description="Log out on this device. Your bots keep running.">
          <div>
            <Button size="sm" variant="secondary" onClick={logout}>
              <LogOut /> Log out
            </Button>
          </div>
        </SettingsSection>
      </SettingsList>
    </PageContainer>
  );
}
