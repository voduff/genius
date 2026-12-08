import { memo, useContext, type MouseEvent } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { AlertCircle, AlertTriangle, EyeOff, HelpCircle, Plus } from 'lucide-react';
import { getBlock, type BlockDef, type HandleDef } from '@genius/shared';
import { cn } from '@/lib/cn';
import { summarize } from '../lib/fields';
import { NODE_WIDTH, type BlockRFNode } from '../lib/graph';
import { EditorStoreContext, useEditorOptional } from '../lib/store';
import { BlockIcon } from './BlockIcon';
import { TemplateText } from './TemplateText';
import { Tip } from './ui';

const FALLBACK_OUTPUTS: HandleDef[] = [{ id: 'next' }, { id: 'error', label: 'Error', tone: 'error' }];

function handleClass(connectable: boolean) {
  return cn('ge-handle', !connectable && 'ge-handle-static');
}

function IssueBadge({ id }: { id: string }) {
  const key = useEditorOptional((s) => {
    const i = s.issueIndex.get(id);
    return i ? `${i.level}|${i.count}|${i.messages.join('\n')}` : '';
  });
  if (!key) return null;
  const [level, count, ...rest] = key.split('|');
  const messages = rest.join('|').split('\n');
  const Icon = level === 'error' ? AlertCircle : AlertTriangle;
  return (
    <Tip
      side="top"
      delay={150}
      label={
        <ul className="max-w-64 space-y-0.5 py-0.5 leading-snug">
          {messages.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      }
    >
      <span className={cn('flex shrink-0 items-center gap-0.5 text-[11px] font-semibold tabular-nums', level === 'error' ? 'text-danger' : 'text-warning')} aria-label={`${count} ${level === 'error' ? 'error' : 'warning'}${count === '1' ? '' : 's'}`}>
        <Icon className="size-3.5" />
        {Number(count) > 1 && count}
      </span>
    </Tip>
  );
}

/** "+" (or the first-block ghost pill) next to an output that has nothing connected yet. */
function AddAfter({ nodeId, handleId, always, ghost }: { nodeId: string; handleId: string; always: boolean; ghost: boolean }) {
  const store = useContext(EditorStoreContext);
  if (!store) return null;
  const open = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    store.emitUI({ type: 'quick-add', nodeId, handleId, anchor: { x: r.right, y: r.top + r.height / 2 } });
  };
  return (
    <button
      type="button"
      className={cn('ge-plus nodrag nopan', ghost && 'ge-ghost')}
      data-always={always || undefined}
      aria-label={ghost ? undefined : 'Add a block here'}
      title={ghost ? undefined : 'Add a block here'}
      onClick={open}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {ghost ? (
        <span className="ge-ghost-btn">
          <Plus /> Add your first block
        </span>
      ) : (
        <span className="ge-plus-btn">
          <Plus strokeWidth={2.25} />
        </span>
      )}
    </button>
  );
}

export const BlockNode = memo(function BlockNode({ id, data, selected, isConnectable }: NodeProps<BlockRFNode>) {
  const editable = !!useContext(EditorStoreContext);
  const def: BlockDef | undefined = getBlock(data.blockType);
  const isTrigger = def?.kind === 'trigger';
  const outputs = def ? def.outputs : FALLBACK_OUTPUTS;
  const multi = outputs.length > 1;
  const custom = data.label?.trim();
  const title = custom || def?.label || 'Unknown block';
  const lines = def ? summarize(def, data.values ?? {}) : [];
  const connectable = isConnectable !== false;

  // which of this node's outputs already lead somewhere, and whether the flow is just its trigger
  const used = useEditorOptional((s) => {
    let out = '';
    for (const e of s.edges) if (e.source === id) out += `${e.sourceHandle ?? ''}|`;
    return out;
  });
  const alone = useEditorOptional((s) => {
    let blocks = 0;
    for (const n of s.nodes) if (n.type === 'block' && ++blocks > 1) return false;
    return blocks === 1;
  });
  const usedSet = used ? new Set(used.split('|')) : null;
  const canAdd = editable && connectable;
  const addAfter = (o: HandleDef, i: number) => (canAdd && !usedSet?.has(o.id) ? <AddAfter nodeId={id} handleId={o.id} always={alone} ghost={alone && !!isTrigger && i === 0} /> : null);

  const eyebrow = !def ? null : isTrigger ? (custom ? `Trigger · ${def.label}` : 'Trigger') : null;
  const sublabel = !def ? data.blockType : !isTrigger && custom ? def.label : null;

  return (
    <div className="ge-node" data-selected={selected || undefined} data-disabled={data.disabled || undefined} data-unknown={!def || undefined} style={{ width: NODE_WIDTH }}>
      {/* header */}
      <div className="relative flex h-11 items-center gap-2 px-3">
        {!isTrigger && <Handle id="in" type="target" position={Position.Left} isConnectable={connectable} className={handleClass(connectable)} />}
        <div className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg', !def ? 'bg-warning/15 text-warning' : isTrigger ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-fg')}>
          {def ? <BlockIcon name={def.icon} className="size-3.5" strokeWidth={2} /> : <HelpCircle className="size-3.5" />}
        </div>
        <div className="min-w-0 flex-1">
          {eyebrow && <div className="truncate text-[10.5px] leading-[13px] font-medium text-muted">{eyebrow}</div>}
          <div className="truncate text-[13px] leading-[17px] font-medium" title={title}>
            {title}
          </div>
          {sublabel && <div className="truncate text-[10.5px] leading-[13px] text-muted">{sublabel}</div>}
        </div>
        {data.disabled && (
          <span className="flex shrink-0 text-muted" title="Disabled — skipped when the flow runs" aria-label="Disabled">
            <EyeOff className="size-3.5" />
          </span>
        )}
        <IssueBadge id={id} />
        {!multi && outputs.length === 1 && (
          <>
            <Handle id={outputs[0].id} type="source" position={Position.Right} isConnectable={connectable} className={handleClass(connectable)} />
            {addAfter(outputs[0], 0)}
          </>
        )}
      </div>

      {/* summary: only what the user actually configured */}
      {lines.length > 0 && (
        <div className={cn('flex flex-col gap-0.5 px-3 pt-0.5', multi ? 'pb-1.5' : 'pb-3')}>
          {lines.map((l) => (
            <div key={l.key} className="flex min-w-0 items-baseline gap-1.5 text-[12px] leading-[18px]" title={l.label ? `${l.label}: ${l.text}` : l.text}>
              {l.label && <span className="shrink-0 text-muted">{l.label}</span>}
              <TemplateText text={l.text} className={cn('min-w-0 truncate', l.label ? 'text-fg/85' : 'text-muted', l.mono && 'font-mono text-[11.5px]')} chipClassName="text-[11px]" />
            </div>
          ))}
        </div>
      )}

      {/* outputs */}
      {multi && (
        <div className="pb-2">
          {outputs.map((o, i) => (
            <div key={o.id} className="relative flex h-6 items-center justify-end gap-1.5 pr-3 text-[11.5px] text-muted">
              {(o.tone === 'success' || o.tone === 'error') && <span aria-hidden className={cn('size-1.5 rounded-full', o.tone === 'success' ? 'bg-success' : 'bg-danger')} />}
              <span>{o.label ?? o.id}</span>
              <Handle id={o.id} type="source" position={Position.Right} isConnectable={connectable} className={handleClass(connectable)} />
              {addAfter(o, i)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
