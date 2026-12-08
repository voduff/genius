import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useReactFlow } from '@xyflow/react';
import { AlertCircle, AlertTriangle, Copy, CopyPlus, Eye, EyeOff, Fingerprint, Maximize, MoreHorizontal, Pencil, Repeat, StickyNote, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { getBlock, type GraphIssue } from '@genius/shared';
import { Button, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui';
import { cn } from '@/lib/cn';
import { FieldEnvContext, type FieldEnv } from '../fields/context';
import { FieldsForm, type FieldError } from '../fields/FieldsForm';
import { motion, type RF } from '../lib/actions';
import { useEditorEnv } from '../lib/env';
import { isBlockNode, isNoteNode, type BlockNodeData, type EditorEdge, type EditorNode } from '../lib/graph';
import { isTypingTarget, MOD } from '../lib/hooks';
import { shallowArrayEqual, useEditor, useEditorStore } from '../lib/store';
import { computeVariables } from '../lib/variables';
import { BlockIcon } from './BlockIcon';
import { TemplateText } from './TemplateText';
import { Disclosure, IconButton, panelCls, Shortcut } from './ui';

const issuesEqual = (a: GraphIssue[], b: GraphIssue[]) => a.length === b.length && a.every((x, i) => x.message === b[i].message && x.field === b[i].field && x.severity === b[i].severity);

/**
 * Floating right-hand panel. Rendered only while something is selected — with nothing selected the canvas
 * keeps the whole width. Esc (outside a text field) or the X deselects and thereby closes it.
 */
export function Inspector() {
  const selected = useEditor((s) => s.nodes.filter((n) => n.selected).map((n) => n.id), shallowArrayEqual);
  if (selected.length === 0) return null;
  return (
    <Shell>
      {selected.length > 1 ? <MultiInspector ids={selected} /> : <SingleInspector key={selected[0]} id={selected[0]} />}
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    // First Esc leaves the text field; the next one (handled by the canvas) deselects.
    if (e.key === 'Escape' && !e.defaultPrevented && isTypingTarget(e.target)) {
      e.preventDefault();
      (e.target as HTMLElement).blur();
      ref.current?.focus({ preventScroll: true });
    }
  };
  return (
    <aside ref={ref} tabIndex={-1} aria-label="Inspector" onKeyDown={onKeyDown} className={cn(panelCls, 'ge-slide-right pointer-events-auto flex max-h-full w-[360px] max-w-[calc(100vw-24px)] flex-col overflow-hidden outline-none')}>
      {children}
    </aside>
  );
}

function SingleInspector({ id }: { id: string }) {
  const type = useEditor((s) => s.nodes.find((n) => n.id === id)?.type);
  if (type === 'note') return <NoteInspector id={id} />;
  return <NodeInspector id={id} />;
}

/** Last rename request each store's inspector has acted on (a fresh inspector must not replay an old one). */
const handledRenameTicks = new WeakMap<object, number>();

/* ───────── block ───────── */

function NodeInspector({ id }: { id: string }) {
  const store = useEditorStore();
  const env = useEditorEnv();
  const data = useEditor((s) => {
    const n = s.nodes.find((x) => x.id === id);
    return isBlockNode(n) ? n.data : null;
  }) as BlockNodeData | null;
  const issues = useEditor((s) => s.issues.filter((i) => i.nodeId === id), issuesEqual);
  const renameTick = useEditor((s) => s.renameTick);
  const focused = useEditor((s) => (s.focusedField?.nodeId === id ? s.focusedField : null));
  const [renaming, setRenaming] = useState(false);

  useEffect(() => {
    if (renameTick !== (handledRenameTicks.get(store) ?? 0)) {
      handledRenameTicks.set(store, renameTick);
      setRenaming(true);
    }
  }, [renameTick, store]);

  // a reveal request for a field this form doesn't render must not linger and fire later
  useEffect(() => {
    if (!focused) return;
    const t = setTimeout(() => store.clearFocusedField(), 500);
    return () => clearTimeout(t);
  }, [focused, store]);

  const getVariables = useCallback(() => {
    const st = store.getState();
    return computeVariables(st.nodes, st.edges, id);
  }, [store, id]);
  const fieldEnv = useMemo<FieldEnv>(() => ({ botId: env.botId, guildId: env.guildId, getVariables }), [env.botId, env.guildId, getVariables]);

  const errors = useMemo(() => {
    const out: Record<string, FieldError> = {};
    for (const i of issues) {
      if (!i.field) continue;
      const key = i.field.split(/[.[]/)[0];
      if (!out[key] || (i.severity === 'error' && out[key].severity !== 'error')) out[key] = { message: i.message, severity: i.severity };
    }
    return out;
  }, [issues]);
  const nodeIssues = issues.filter((i) => !i.field);

  const onChange = useCallback((key: string, v: unknown) => store.updateValue(id, key, v), [store, id]);
  const focus = useMemo(() => (focused ? { key: focused.field, tick: focused.tick } : null), [focused]);
  const onFocusHandled = useCallback(() => store.clearFocusedField(), [store]);

  if (!data) return null;
  const def = getBlock(data.blockType);
  const isTrigger = def?.kind === 'trigger';
  const custom = data.label?.trim();
  const title = custom || def?.label || 'Unknown block';
  const description = def?.description ?? `The block type “${data.blockType}” isn't in the catalog. It will be skipped or fail at runtime.`;

  return (
    <>
      <header className="shrink-0 px-4 pt-3 pb-3">
        <div className="flex items-center gap-2">
          <div className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg', !def ? 'bg-warning/15 text-warning' : isTrigger ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-fg')}>
            <BlockIcon name={def?.icon} className="size-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            {renaming ? (
              <RenameInput value={data.label ?? ''} placeholder={def?.label ?? 'Label'} onCommit={(v) => store.setLabel(id, v)} onDone={() => setRenaming(false)} />
            ) : (
              <button
                type="button"
                onClick={() => setRenaming(true)}
                title={`${title} — click to rename`}
                className="-mx-1.5 block max-w-[calc(100%+12px)] rounded-md px-1.5 text-left transition-colors duration-150 hover:bg-surface-2"
              >
                <span className="block truncate text-[14px] leading-7 font-semibold">{title}</span>
              </button>
            )}
            {custom && def && !renaming && <div className="-mt-0.5 text-[11.5px] leading-tight text-muted">{def.label}</div>}
          </div>
          {data.disabled && <span className="flex h-5 shrink-0 items-center rounded-md bg-surface-2 px-1.5 text-[11px] font-medium text-muted">Disabled</span>}
          <div className="-mr-1.5 flex shrink-0 items-center">
            <Menu>
              <MenuTrigger asChild>
                <IconButton label="Block actions" size="sm" noTip>
                  <MoreHorizontal />
                </IconButton>
              </MenuTrigger>
              <MenuContent align="end" className="min-w-52">
                <MenuItem onSelect={() => setTimeout(() => setRenaming(true), 0)}>
                  <Pencil /> <span className="flex-1">Rename</span> <Shortcut>F2</Shortcut>
                </MenuItem>
                {!isTrigger && (
                  <MenuItem onSelect={() => store.duplicate([id])}>
                    <CopyPlus /> <span className="flex-1">Duplicate</span> <Shortcut>{MOD}D</Shortcut>
                  </MenuItem>
                )}
                {!isTrigger && (
                  <MenuItem onSelect={() => store.setDisabled([id], !data.disabled)}>
                    {data.disabled ? <Eye /> : <EyeOff />} {data.disabled ? 'Enable' : 'Disable'}
                  </MenuItem>
                )}
                {isTrigger && (
                  <MenuItem onSelect={() => store.emitUI({ type: 'pick-trigger' })}>
                    <Repeat /> Replace trigger…
                  </MenuItem>
                )}
                <MenuItem
                  onSelect={() => {
                    void navigator.clipboard?.writeText(id);
                    toast.success('Block ID copied');
                  }}
                >
                  <Fingerprint /> Copy block ID
                </MenuItem>
                <MenuSeparator />
                <MenuItem danger onSelect={() => store.deleteNodes([id])}>
                  <Trash2 /> <span className="flex-1">Delete</span> <Shortcut className="text-danger/70">⌫</Shortcut>
                </MenuItem>
              </MenuContent>
            </Menu>
            <IconButton label="Close" shortcut="Esc" size="sm" side="bottom" onClick={store.clearSelection}>
              <X />
            </IconButton>
          </div>
        </div>
        <p className="mt-2 line-clamp-2 text-[12.5px] leading-snug text-muted" title={description}>
          {description}
        </p>
      </header>

      <div className="ge-scroll min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-4">
        {nodeIssues.length > 0 && (
          <div className="mb-4 flex flex-col gap-1.5">
            {nodeIssues.map((i, k) => (
              <div key={k} className={cn('flex items-start gap-2 rounded-lg px-2.5 py-2 text-[12.5px] leading-snug', i.severity === 'error' ? 'bg-danger/10 text-danger' : 'bg-warning/10 text-warning')}>
                {i.severity === 'error' ? <AlertCircle className="mt-px size-3.5 shrink-0" /> : <AlertTriangle className="mt-px size-3.5 shrink-0" />}
                {i.message}
              </div>
            ))}
          </div>
        )}

        {def ? (
          <FieldEnvContext.Provider value={fieldEnv}>
            {def.fields.length ? (
              <FieldsForm fields={def.fields} value={data.values ?? {}} onChange={onChange} errors={errors} focus={focus} onFocusHandled={onFocusHandled} />
            ) : (
              <p className="text-[13px] text-muted">This block has no settings.</p>
            )}
          </FieldEnvContext.Provider>
        ) : (
          <pre className="overflow-x-auto rounded-lg bg-surface-2 p-3 font-mono text-[11.5px] text-muted">{JSON.stringify(data.values, null, 2)}</pre>
        )}

        {def && <Outputs nodeId={id} />}
      </div>
    </>
  );
}

function RenameInput({ value, placeholder, onCommit, onDone }: { value: string; placeholder: string; onCommit: (v: string) => void; onDone: () => void }) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  const mountedAt = useRef(0);
  useEffect(() => {
    mountedAt.current = performance.now();
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      value={draft}
      maxLength={80}
      placeholder={placeholder}
      aria-label="Block label"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        // A menu that just closed hands focus back to its trigger — take it back instead of ending the rename.
        if (!cancelled.current && performance.now() - mountedAt.current < 250) {
          requestAnimationFrame(() => ref.current?.focus());
          return;
        }
        if (!cancelled.current && draft.trim() !== value.trim()) onCommit(draft.trim());
        onDone();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      className="-mx-1.5 block h-7 w-[calc(100%+12px)] rounded-md border border-ring bg-surface px-[5px] text-[14px] font-semibold text-fg outline-none placeholder:font-normal placeholder:text-subtle"
    />
  );
}

/** Variables this node makes available downstream (with <outputVar> substituted). Collapsed by default. */
function Outputs({ nodeId }: { nodeId: string }) {
  const items = useEditor((s) => {
    const n = s.nodes.find((x) => x.id === nodeId);
    if (!isBlockNode(n)) return [] as string[];
    const def = getBlock(n.data.blockType);
    if (!def?.provides?.length) return [] as string[];
    const varKeys = new Set(def.fields.filter((f) => f.type === 'variable').map((f) => f.key));
    return def.provides.map((p) => {
      const path = p.path.replace(/<(\w+)>/g, (m, k: string) => {
        const v = n.data.values[k];
        return varKeys.has(k) && typeof v === 'string' && v.trim() ? v.trim() : m;
      });
      return `${path}\u0000${p.description}`;
    });
  }, shallowArrayEqual);
  if (!items.length) return null;
  return (
    <Disclosure className="mt-1" title="Outputs" meta={<span className="text-[12px] font-normal text-muted tabular-nums">{items.length}</span>}>
      <p className="mb-2 text-[12px] leading-snug text-muted">Values later blocks can use. Click one to copy it.</p>
      <div className="-mx-1 flex flex-col pb-1">
        {items.map((it) => {
          const [path, desc] = it.split('\u0000');
          return (
            <button
              key={path}
              type="button"
              title={`Copy {${path}}`}
              onClick={() => {
                void navigator.clipboard?.writeText(`{${path}}`);
                toast.success(`Copied {${path}}`);
              }}
              className="group flex min-h-8 w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md px-1 py-1 text-left transition-colors duration-150 hover:bg-surface-2"
            >
              <TemplateText text={`{${path}}`} className="shrink-0" chipClassName="text-[11.5px] text-fg" />
              <span className="min-w-0 flex-1 text-[12px] leading-snug text-muted">{desc}</span>
              <Copy className="size-3 shrink-0 text-muted opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100" />
            </button>
          );
        })}
      </div>
    </Disclosure>
  );
}

/* ───────── note ───────── */

function NoteInspector({ id }: { id: string }) {
  const store = useEditorStore();
  const text = useEditor((s) => {
    const n = s.nodes.find((x) => x.id === id);
    return isNoteNode(n) ? n.data.text : '';
  });
  return (
    <>
      <header className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-3">
        <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-fg">
          <StickyNote className="size-3.5" />
        </div>
        <h2 className="min-w-0 flex-1 text-[14px] leading-7 font-semibold">Note</h2>
        <div className="-mr-1.5 flex shrink-0 items-center">
          <IconButton label="Delete note" shortcut="⌫" size="sm" side="bottom" className="hover:bg-danger/10 hover:text-danger" onClick={() => store.deleteNodes([id])}>
            <Trash2 />
          </IconButton>
          <IconButton label="Close" shortcut="Esc" size="sm" side="bottom" onClick={store.clearSelection}>
            <X />
          </IconButton>
        </div>
      </header>
      <div className="px-4 pb-4">
        <textarea
          value={text}
          onChange={(e) => store.updateNote(id, e.target.value)}
          rows={7}
          placeholder="Write a note…"
          aria-label="Note text"
          className="ge-scroll block w-full resize-none rounded-lg border border-border bg-surface px-2.5 py-2 text-[13px] leading-relaxed text-fg outline-none transition-colors duration-150 placeholder:text-subtle hover:border-border-strong focus:border-ring"
        />
        <p className="mt-2 text-[12px] leading-snug text-muted">Notes are for people. The bot ignores them.</p>
      </div>
    </>
  );
}

/* ───────── multi-selection ───────── */

function MultiInspector({ ids }: { ids: string[] }) {
  const store = useEditorStore();
  const rf = useReactFlow<EditorNode, EditorEdge>() as RF;
  const summary = useEditor(
    (s) => {
      const nodes = s.nodes.filter((n) => ids.includes(n.id));
      const blocks = nodes.filter(isBlockNode);
      return [blocks.length, nodes.length - blocks.length, blocks.length > 0 && blocks.every((b) => b.data.disabled) ? 1 : 0] as const;
    },
    (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2],
  );
  const [blocks, notes, allDisabled] = summary;
  const parts = [blocks && `${blocks} block${blocks === 1 ? '' : 's'}`, notes && `${notes} note${notes === 1 ? '' : 's'}`].filter(Boolean).join(', ');
  return (
    <>
      <header className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-1">
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] leading-7 font-semibold">{ids.length} selected</h2>
        </div>
        <div className="-mr-1.5 flex shrink-0 items-center">
          <Menu>
            <MenuTrigger asChild>
              <IconButton label="More actions" size="sm" noTip>
                <MoreHorizontal />
              </IconButton>
            </MenuTrigger>
            <MenuContent align="end" className="min-w-52">
              <MenuItem onSelect={() => store.copy(ids) && toast.success('Copied to clipboard')}>
                <Copy /> <span className="flex-1">Copy</span> <Shortcut>{MOD}C</Shortcut>
              </MenuItem>
              {blocks > 0 && (
                <MenuItem onSelect={() => store.setDisabled(ids, !allDisabled)}>
                  {allDisabled ? <Eye /> : <EyeOff />} {allDisabled ? 'Enable' : 'Disable'}
                </MenuItem>
              )}
              <MenuItem onSelect={() => rf.fitView({ nodes: ids.map((id) => ({ id })), duration: motion(300), padding: 0.3, maxZoom: 1 })}>
                <Maximize /> Zoom to selection
              </MenuItem>
            </MenuContent>
          </Menu>
          <IconButton label="Close" shortcut="Esc" size="sm" side="bottom" onClick={store.clearSelection}>
            <X />
          </IconButton>
        </div>
      </header>
      <div className="px-4 pb-4">
        <p className="text-[12.5px] leading-snug text-muted">{parts}. Drag any of them to move the selection together.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button variant="secondary" size="sm" onClick={() => store.duplicate(ids)}>
            <CopyPlus /> Duplicate
          </Button>
          <Button variant="danger" size="sm" onClick={() => store.deleteNodes(ids)}>
            <Trash2 /> Delete
          </Button>
        </div>
      </div>
    </>
  );
}
