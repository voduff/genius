import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Bot } from '@genius/shared';
import { Button } from '@/components/ui';
import { api, ApiError, qk } from '@/lib/api';
import { writeBot } from '@/lib/bots';
import { SecretInput } from './secret-input';

/** Paste/replace a bot token. The server validates it against Discord. */
export function TokenForm({ bot, submitLabel = 'Save token', onSaved, id }: { bot: Bot; submitLabel?: string; onSaved?: (b: Bot) => void; id?: string }) {
  const qc = useQueryClient();
  const [token, setToken] = useState('');
  const m = useMutation({
    mutationFn: () => api.bots.update(bot.id, { token: token.trim() }),
    onSuccess: (b) => {
      writeBot(qc, b);
      qc.invalidateQueries({ queryKey: qk.bots });
      setToken('');
      toast.success(b.discordUsername ? `Connected as @${b.discordUsername}` : 'Token saved');
      onSaved?.(b);
    },
  });
  const err = m.error ? (m.error instanceof ApiError && m.error.fields?.token) || m.error.message : undefined;
  return (
    <form
      className="space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (token.trim()) m.mutate();
      }}
    >
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <SecretInput id={id} aria-label={id ? undefined : 'Bot token'} value={token} onChange={setToken} placeholder="Paste your bot token" invalid={!!err} />
        </div>
        <Button type="submit" variant={token.trim() ? 'primary' : 'secondary'} loading={m.isPending} disabled={!token.trim()}>
          {submitLabel}
        </Button>
      </div>
      {err ? (
        <p className="text-xs leading-5 text-danger" role="alert">
          {err}
        </p>
      ) : (
        <p className="text-xs leading-5 text-muted">Encrypted at rest and never shown again.</p>
      )}
    </form>
  );
}
