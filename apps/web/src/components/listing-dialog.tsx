import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { FlowSummary, MarketplaceItem } from '@genius/shared';
import { Button, Dialog, DialogContent, Field, Input, Label, Segmented, Select, Textarea } from '@/components/ui';
import { Markdown } from './markdown';
import { TagsInput } from './tags-input';
import { api, ApiError, qk } from '@/lib/api';
import { useBots } from '@/lib/bots';

type Props =
  | { mode: 'publish'; flow: FlowSummary; open: boolean; onOpenChange: (o: boolean) => void }
  | { mode: 'edit'; item: MarketplaceItem; open: boolean; onOpenChange: (o: boolean) => void };

const README_TEMPLATE = `## What it does

Describe the command or event and what it sends.

## Setup

1. Install it to your bot
2. Adjust the channel / role fields in the editor
3. Start your bot
`;

/** Publish a flow to the marketplace, or edit an existing listing (author only). */
export function ListingDialog(props: Props) {
  const { open, onOpenChange } = props;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [readme, setReadme] = useState('');
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [snapBot, setSnapBot] = useState('');
  const [snapFlow, setSnapFlow] = useState('');

  const tagSuggestions = useQuery({ queryKey: qk.marketplaceTags, queryFn: api.marketplace.tags, enabled: open, staleTime: 5 * 60_000 });
  const bots = useBots();
  const snapFlows = useQuery({ queryKey: qk.flows(snapBot), queryFn: () => api.flows.list(snapBot), enabled: props.mode === 'edit' && !!snapBot });

  useEffect(() => {
    if (!open) return;
    if (props.mode === 'publish') {
      setName(props.flow.name);
      setDescription(props.flow.description);
      setTags([]);
      setReadme(README_TEMPLATE);
    } else {
      setName(props.item.name);
      setDescription(props.item.description);
      setTags(props.item.tags);
      setReadme(props.item.readme);
    }
    setTab('write');
    setSnapBot('');
    setSnapFlow('');
    m.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const m = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), description: description.trim(), readme, tags };
      return props.mode === 'publish' ? api.marketplace.publish({ ...body, flowId: props.flow.id }) : api.marketplace.update(props.item.id, { ...body, flowId: snapFlow || undefined });
    },
    onSuccess: (item) => {
      qc.setQueryData(qk.marketplaceItem(item.id), item);
      qc.invalidateQueries({ queryKey: ['marketplace'] });
      qc.invalidateQueries({ queryKey: qk.overview });
      if (props.mode === 'publish') {
        qc.invalidateQueries({ queryKey: qk.flows(props.flow.botId) });
        toast.success('Published to the marketplace', { action: { label: 'View', onClick: () => navigate(`/app/marketplace/${item.id}`) } });
      } else {
        toast.success(snapFlow ? `Listing updated to v${item.version}` : 'Listing updated');
      }
      onOpenChange(false);
    },
    onError: (e) => {
      if (!(e instanceof ApiError && e.fields)) toast.error(props.mode === 'publish' ? "Couldn't publish" : "Couldn't save", { description: e.message });
    },
  });
  const f = m.error instanceof ApiError ? m.error.fields : undefined;
  const valid = name.trim().length > 0 && description.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={props.mode === 'publish' ? 'Publish to marketplace' : 'Edit listing'}
        description={props.mode === 'publish' ? 'Share a snapshot of this flow. Your bot token and data are never included.' : undefined}
        className="max-w-2xl"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" form="listing-form" loading={m.isPending} disabled={!valid}>
              {props.mode === 'publish' ? 'Publish' : 'Save changes'}
            </Button>
          </>
        }
      >
        <form
          id="listing-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) m.mutate();
          }}
        >
          <Field label="Name" error={f?.name}>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus aria-invalid={!!f?.name} />
          </Field>
          <Field label="Short description" error={f?.description} help={`${description.length}/160`}>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={160} placeholder="One sentence about what it does" aria-invalid={!!f?.description} />
          </Field>
          <Field label="Tags" error={f?.tags} help="Up to 5. Press Enter or comma to add.">
            <TagsInput value={tags} onChange={setTags} max={5} suggestions={tagSuggestions.data?.map((t) => t.tag) ?? []} />
          </Field>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="listing-readme">Readme</Label>
              <Segmented
                size="xs"
                aria-label="Readme view"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'write', label: 'Write' },
                  { value: 'preview', label: 'Preview' },
                ]}
              />
            </div>
            {tab === 'write' ? (
              <Textarea id="listing-readme" value={readme} onChange={(e) => setReadme(e.target.value)} className="min-h-56 font-mono text-[13px]" placeholder="Markdown supported" />
            ) : (
              <div className="min-h-56 rounded-lg border border-border bg-surface px-3 py-2">{readme.trim() ? <Markdown>{readme}</Markdown> : <p className="text-sm text-muted">Nothing to preview.</p>}</div>
            )}
            {f?.readme && (
              <p className="text-xs text-danger" role="alert">
                {f.readme}
              </p>
            )}
          </div>

          {props.mode === 'edit' && (
            <div className="space-y-3 border-t border-border pt-4">
              <div>
                <p className="text-[13px] font-medium">Update the flow snapshot</p>
                <p className="mt-0.5 text-xs leading-5 text-muted">Optional. Replaces the published graph with one of your flows and bumps the version (currently v{props.item.version}).</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Select
                  aria-label="Bot"
                  value={snapBot}
                  onChange={(e) => {
                    setSnapBot(e.target.value);
                    setSnapFlow('');
                  }}
                >
                  <option value="">Choose a bot…</option>
                  {bots.data?.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
                <Select aria-label="Flow" value={snapFlow} onChange={(e) => setSnapFlow(e.target.value)} disabled={!snapBot || snapFlows.isPending}>
                  <option value="">{snapBot && snapFlows.isPending ? 'Loading…' : 'Keep current snapshot'}</option>
                  {snapFlows.data?.map((fl) => (
                    <option key={fl.id} value={fl.id}>
                      {fl.name}
                    </option>
                  ))}
                </Select>
              </div>
              {f?.flowId && <p className="text-xs text-danger">{f.flowId}</p>}
            </div>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
