import { useReactFlow } from '@xyflow/react';
import { ChevronRight, Zap } from 'lucide-react';
import { flowKindForTrigger, getBlock, type DiscordGuildLite } from '@genius/shared';
import { Select, Switch } from '@/components/ui';
import { focusNode, type RF } from '../lib/actions';
import { findTrigger, type EditorEdge, type EditorNode } from '../lib/graph';
import { useEditor, useEditorStore } from '../lib/store';
import { BlockIcon } from './BlockIcon';

const labelCls = 'text-[12.5px] font-medium text-fg';
const inputCls =
  'w-full rounded-lg border border-border bg-surface px-2.5 text-[13px] text-fg outline-none transition-colors duration-150 placeholder:text-subtle hover:border-border-strong focus:border-ring';

/** Content of the "Flow settings" popover opened from the flow name in the top bar. */
export function FlowSettings({ guilds, guildId, onGuildChange, onClose }: { guilds: DiscordGuildLite[]; guildId: string | null; onGuildChange: (id: string) => void; onClose: () => void }) {
  const store = useEditorStore();
  const rf = useReactFlow<EditorNode, EditorEdge>() as RF;
  const meta = useEditor((s) => s.meta);
  const trigger = useEditor((s) => findTrigger(s.nodes));
  const triggerDef = trigger ? getBlock(trigger.data.blockType) : undefined;
  const counts = useEditor((s) => `${s.nodes.filter((n) => n.type === 'block').length}|${s.edges.length}`).split('|');
  const kind = trigger ? flowKindForTrigger(trigger.data.blockType) : null;
  const triggerName = trigger && typeof trigger.data.values?.name === 'string' && trigger.data.values.name.trim() ? trigger.data.values.name.trim() : null;

  return (
    <div className="ge-scroll flex max-h-[min(560px,var(--radix-popover-content-available-height))] flex-col gap-4 overflow-y-auto p-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="flow-name" className={labelCls}>
          Name
        </label>
        <input
          id="flow-name"
          autoFocus
          value={meta.name}
          maxLength={100}
          onChange={(e) => store.setMeta({ name: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && onClose()}
          placeholder="Untitled flow"
          className={`${inputCls} h-8`}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="flow-desc" className={labelCls}>
          Description
        </label>
        <textarea
          id="flow-desc"
          value={meta.description}
          onChange={(e) => store.setMeta({ description: e.target.value })}
          rows={3}
          placeholder="What does this flow do?"
          className={`${inputCls} resize-none py-2 leading-relaxed`}
        />
      </div>

      <label className="flex cursor-pointer items-start justify-between gap-4">
        <span className="min-w-0">
          <span className={`block ${labelCls}`}>Enabled</span>
          <span className="mt-0.5 block text-[12px] leading-snug text-muted">Disabled flows don't run, and their commands aren't registered.</span>
        </span>
        <Switch className="mt-0.5" checked={meta.enabled} onCheckedChange={(c) => store.setMeta({ enabled: c })} />
      </label>

      <div className="flex flex-col gap-1.5">
        <span className={labelCls}>Trigger</span>
        {trigger && triggerDef ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              focusNode(rf, store, trigger.id);
            }}
            className="group flex h-11 w-full items-center gap-2 rounded-lg bg-surface-2 px-2 text-left transition-colors duration-150 hover:bg-surface-3"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-fg">
              <BlockIcon name={triggerDef.icon} className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13px] font-medium" title={trigger.data.label || triggerDef.label}>
                {trigger.data.label || triggerDef.label}
              </span>
              <span className="block truncate text-[11.5px] text-muted">
                {kind === 'command' ? 'Command' : 'Event'}
                {triggerName && ` · ${kind === 'command' && trigger.data.blockType === 'trigger.slash_command' ? '/' : ''}${triggerName}`}
              </span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted transition-transform duration-150 group-hover:translate-x-0.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              onClose();
              store.emitUI({ type: 'pick-trigger' });
            }}
            className="flex h-11 w-full items-center gap-2 rounded-lg border border-dashed border-border-strong px-2 text-left text-[13px] text-muted transition-colors duration-150 hover:border-fg/40 hover:text-fg"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-2">
              <Zap className="size-3.5" />
            </span>
            Choose a trigger…
          </button>
        )}
      </div>

      {guilds.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="flow-test-guild" className={labelCls}>
            Test server
          </label>
          <Select id="flow-test-guild" value={guildId ?? ''} onChange={(e) => onGuildChange(e.target.value)} className="h-8 rounded-lg px-2.5 text-[13px]">
            {guilds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
          <p className="text-[12px] leading-snug text-muted">Channel and role pickers list this server's channels and roles.</p>
        </div>
      )}

      <p className="text-[12px] text-muted tabular-nums">
        {counts[0]} {counts[0] === '1' ? 'block' : 'blocks'} · {counts[1]} {counts[1] === '1' ? 'connection' : 'connections'}
      </p>
    </div>
  );
}
