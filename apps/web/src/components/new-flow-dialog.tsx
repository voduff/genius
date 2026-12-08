import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Check, Search } from 'lucide-react';
import { toast } from 'sonner';
import { BLOCKS, flowKindForTrigger, type FlowKind } from '@genius/shared';
import { Button, Dialog, DialogContent, Field, Input, Label } from '@/components/ui';
import { BlockIcon } from './block-icon';
import { api, ApiError, qk } from '@/lib/api';
import { cn } from '@/lib/cn';

export function NewFlowDialog({ botId, open, onOpenChange, kind = 'command' }: { botId: string; open: boolean; onOpenChange: (o: boolean) => void; kind?: FlowKind }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const triggers = useMemo(() => BLOCKS.filter((b) => b.kind === 'trigger' && !b.hidden), []);
  const groups = useMemo(
    () => [
      { kind: 'command' as const, label: 'Commands', items: triggers.filter((t) => flowKindForTrigger(t.type) === 'command') },
      { kind: 'event' as const, label: 'Events', items: triggers.filter((t) => flowKindForTrigger(t.type) === 'event') },
    ],
    [triggers],
  );
  const ordered = kind === 'event' ? [...groups].reverse() : groups;
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName('');
      setTrigger(groups.find((g) => g.kind === kind)?.items[0]?.type ?? triggers[0]?.type ?? null);
      create.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind]);

  const selected = triggers.find((t) => t.type === trigger);

  const create = useMutation({
    mutationFn: () => api.flows.create(botId, { name: name.trim() || selected?.label || 'Untitled', triggerType: trigger ?? undefined }),
    onSuccess: (flow) => {
      qc.invalidateQueries({ queryKey: qk.flows(botId) });
      qc.invalidateQueries({ queryKey: qk.bot(botId) });
      qc.invalidateQueries({ queryKey: qk.bots });
      toast.success(`Created “${flow.name}”`);
      onOpenChange(false);
      navigate(`/app/bots/${botId}/flows/${flow.id}`);
    },
    onError: (e) => {
      if (!(e instanceof ApiError && e.fields)) toast.error("Couldn't create", { description: e.message });
    },
  });
  const fields = create.error instanceof ApiError ? create.error.fields : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={kind === 'event' ? 'New event' : 'New command'}
        description="Pick what starts it. You’ll build the rest in the editor."
        className="max-w-xl"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" form="new-flow-form" loading={create.isPending} disabled={!trigger}>
              Create &amp; open editor
            </Button>
          </>
        }
      >
        <form
          id="new-flow-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (trigger) create.mutate();
          }}
        >
          <Field label="Name" error={fields?.name}>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={selected ? (flowKindForTrigger(selected.type) === 'command' ? 'e.g. ping' : `e.g. ${selected.label}`) : 'Untitled'}
              autoFocus
              maxLength={80}
            />
          </Field>
          <div className="space-y-1.5">
            <Label id="new-flow-trigger-label">Trigger</Label>
            <Command className="overflow-hidden rounded-lg border border-border bg-surface" loop label="Trigger">
              <div className="flex items-center gap-2 border-b border-border px-3">
                <Search className="size-4 shrink-0 text-subtle" aria-hidden />
                <Command.Input placeholder="Search triggers…" aria-labelledby="new-flow-trigger-label" className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle" />
              </div>
              <Command.List className="max-h-64 overflow-y-auto p-1">
                <Command.Empty className="py-8 text-center text-[13px] text-muted">No triggers match.</Command.Empty>
                {ordered.map(
                  (g) =>
                    g.items.length > 0 && (
                      <Command.Group key={g.kind} heading={g.label}>
                        {g.items.map((t) => {
                          const active = t.type === trigger;
                          return (
                            <Command.Item
                              key={t.type}
                              value={t.type}
                              keywords={[t.label, t.description, ...(t.keywords ?? [])]}
                              onSelect={() => setTrigger(t.type)}
                              aria-checked={active}
                              className={cn(
                                'flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 select-none data-[selected=true]:bg-surface-2',
                                active && 'bg-surface-2',
                              )}
                            >
                              <span className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md', active ? 'bg-accent text-accent-fg' : 'bg-surface-2 text-muted')}>
                                <BlockIcon name={t.icon} className="size-3.5" aria-hidden />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-[13px] leading-5 font-medium">{t.label}</span>
                                <span className="block text-xs leading-4 text-muted">{t.description}</span>
                              </span>
                              {active && <Check className="mt-1.5 size-4 shrink-0" aria-hidden />}
                            </Command.Item>
                          );
                        })}
                      </Command.Group>
                    ),
                )}
              </Command.List>
            </Command>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
