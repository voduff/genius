import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button, Dialog, DialogContent, Field, Input } from '@/components/ui';
import { api, ApiError, qk } from '@/lib/api';
import { SecretInput } from './secret-input';

export function NewBotDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [token, setToken] = useState('');
  const create = useMutation({
    mutationFn: () => api.bots.create({ name: name.trim(), token: token.trim() || undefined }),
    onSuccess: (bot) => {
      qc.invalidateQueries({ queryKey: qk.bots });
      qc.invalidateQueries({ queryKey: qk.overview });
      qc.setQueryData(qk.bot(bot.id), bot);
      toast.success(`${bot.name} created`);
      onOpenChange(false);
      navigate(`/app/bots/${bot.id}`);
    },
  });
  useEffect(() => {
    if (open) {
      setName('');
      setToken('');
      create.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const fields = create.error instanceof ApiError ? create.error.fields : undefined;
  const formError = create.error && !fields ? create.error.message : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="New bot"
        description="Give it a name. You can connect a Discord token now or later."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" form="new-bot-form" loading={create.isPending} disabled={!name.trim()}>
              Create bot
            </Button>
          </>
        }
      >
        <form
          id="new-bot-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create.mutate();
          }}
        >
          <Field label="Name" error={fields?.name}>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Moderation Bot" autoFocus maxLength={64} aria-invalid={!!fields?.name} />
          </Field>
          <Field
            label={
              <>
                Bot token <span className="font-normal text-muted">(optional)</span>
              </>
            }
            error={fields?.token}
            help={
              <>
                From the{' '}
                <a href="https://discord.com/developers/applications" target="_blank" rel="noreferrer" className="text-fg underline decoration-border-strong underline-offset-2 hover:decoration-fg">
                  Discord Developer Portal
                </a>{' '}
                → your app → Bot → Reset Token. Stored encrypted, never shown again.
              </>
            }
          >
            <SecretInput value={token} onChange={setToken} placeholder="MTEx…" invalid={!!fields?.token} />
          </Field>
          {formError && (
            <p className="text-[13px] text-danger" role="alert">
              {formError}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
