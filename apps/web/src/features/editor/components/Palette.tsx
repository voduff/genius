import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useReactFlow } from '@xyflow/react';
import { ChevronRight, Search, X } from 'lucide-react';
import { BLOCKS, CATEGORIES, type BlockDef } from '@genius/shared';
import { Kbd } from '@/components/ui';
import { cn } from '@/lib/cn';
import { addBlockSmart, DRAG_MIME, type RF } from '../lib/actions';
import { findTrigger, type EditorEdge, type EditorNode } from '../lib/graph';
import { isTypingTarget, useLocalStorage } from '../lib/hooks';
import { useEditor, useEditorStore } from '../lib/store';
import { BlockIcon } from './BlockIcon';
import { HoverInfo, panelCls, sectionLabelCls } from './ui';

/* ───────── catalog shaping ───────── */

/** Most-used blocks, resolved by type (missing ones are skipped). */
const SUGGESTED_TYPES = ['action.send_message', 'condition.compare', 'data.set_variable', 'action.http_request', 'logic.wait', 'db.get', 'db.set', 'action.add_role'];

const SECTIONS: { id: string; label: string; categories: string[] }[] = [
  { id: 'start', label: 'Start', categories: ['triggers'] },
  { id: 'discord', label: 'Discord', categories: ['messages', 'interactions', 'members', 'moderation', 'roles', 'channels', 'threads', 'voice', 'server', 'webhooks', 'emojis', 'events', 'invites', 'bot'] },
  { id: 'logic', label: 'Logic', categories: ['conditions', 'logic'] },
  { id: 'data', label: 'Data & tools', categories: ['variables', 'database', 'http', 'text', 'math', 'time'] },
];

interface Category {
  id: string;
  label: string;
  icon: string;
  items: BlockDef[];
}

const VISIBLE = BLOCKS.filter((b) => !b.hidden);
const CATEGORY_LABEL = new Map<string, string>(CATEGORIES.map((c) => [c.id, c.label]));

/** Categories in catalog order, bucketed into sections; unknown categories land in the last section. */
function buildSections(includeTriggers: boolean): { id: string; label: string; categories: Category[] }[] {
  const byCat = new Map<string, BlockDef[]>();
  for (const b of VISIBLE) (byCat.get(b.category) ?? byCat.set(b.category, []).get(b.category)!).push(b);
  const ordered: Category[] = [
    ...CATEGORIES.filter((c) => byCat.has(c.id)).map((c) => ({ id: c.id as string, label: c.label, icon: c.icon, items: byCat.get(c.id)! })),
    ...[...byCat.keys()].filter((k) => !CATEGORIES.some((c) => c.id === k)).map((k) => ({ id: k, label: k.replace(/^\w/, (ch) => ch.toUpperCase()), icon: 'Box', items: byCat.get(k)! })),
  ];
  const known = new Set(SECTIONS.flatMap((s) => s.categories));
  return SECTIONS.map((s, i) => ({
    id: s.id,
    label: s.label,
    categories: ordered.filter((c) => (s.categories.includes(c.id) || (i === SECTIONS.length - 1 && !known.has(c.id))) && (includeTriggers || c.id !== 'triggers')),
  })).filter((s) => s.categories.length > 0);
}

/** Rank: label prefix > label word > label substring > keyword > description/type. -1 = no match. */
function score(b: BlockDef, terms: string[]): number {
  const label = b.label.toLowerCase();
  const words = label.split(/[^a-z0-9]+/);
  const keywords = (b.keywords ?? []).map((k) => k.toLowerCase());
  const desc = `${b.description} ${b.type}`.toLowerCase();
  let total = 0;
  for (const t of terms) {
    if (label.startsWith(t)) total += 0;
    else if (words.some((w) => w.startsWith(t))) total += 1;
    else if (label.includes(t)) total += 2;
    else if (keywords.some((k) => k.startsWith(t))) total += 4;
    else if (keywords.some((k) => k.includes(t))) total += 5;
    else if (desc.includes(t)) total += 8;
    else return -1;
  }
  return total;
}

function onDragStart(e: DragEvent, type: string) {
  e.dataTransfer.setData(DRAG_MIME, type);
  e.dataTransfer.effectAllowed = 'copy';
}

/* ───────── panel ───────── */

export function Palette() {
  const store = useEditorStore();
  const rf = useReactFlow<EditorNode, EditorEdge>() as RF;
  const hasTrigger = useEditor((s) => !!findTrigger(s.nodes));
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useLocalStorage<string[]>('genius.editor.paletteExpanded', []);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !isTypingTarget(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const add = useCallback((type: string) => void addBlockSmart(rf, store, type), [rf, store]);

  const query = q.trim().toLowerCase();
  const results = useMemo(() => {
    const terms = query.split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return VISIBLE.filter((b) => !hasTrigger || b.kind !== 'trigger')
      .map((b, i) => ({ b, s: score(b, terms), i }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => a.s - b.s || a.i - b.i)
      .map((x) => x.b);
  }, [query, hasTrigger]);
  const sections = useMemo(() => buildSections(!hasTrigger), [hasTrigger]);
  const suggested = useMemo(() => SUGGESTED_TYPES.map((t) => VISIBLE.find((b) => b.type === t)).filter((b): b is BlockDef => !!b), []);
  const searching = query.length > 0;

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    if (searching) listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, searching]);

  const toggle = (id: string) => setExpanded((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  return (
    <aside aria-label="Blocks" className={cn(panelCls, 'ge-slide-left pointer-events-auto flex max-h-full w-[264px] flex-col overflow-hidden')}>
      <div className="shrink-0 p-2">
        <div className="flex h-8 items-center gap-2 rounded-lg bg-surface-2 px-2.5 ring-1 ring-transparent transition-shadow duration-150 focus-within:ring-ring">
          <Search className="size-3.5 shrink-0 text-muted" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                if (q) setQ('');
                else e.currentTarget.blur();
              } else if (e.key === 'ArrowDown' && results.length) {
                e.preventDefault();
                setActive((a) => (a + 1) % results.length);
              } else if (e.key === 'ArrowUp' && results.length) {
                e.preventDefault();
                setActive((a) => (a - 1 + results.length) % results.length);
              } else if (e.key === 'Enter' && results[active]) {
                e.preventDefault();
                add(results[active].type);
              }
            }}
            placeholder="Search blocks"
            aria-label="Search blocks"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-subtle"
          />
          {q ? (
            <button type="button" onClick={() => (setQ(''), inputRef.current?.focus())} className="-mr-2 flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-3 hover:text-fg" aria-label="Clear search">
              <X className="size-3.5" />
            </button>
          ) : (
            <Kbd className="border-0 bg-surface-3">/</Kbd>
          )}
        </div>
      </div>

      <div ref={listRef} className="ge-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {searching ? (
          results.length ? (
            <div role="listbox" aria-label="Search results">
              {results.map((b, i) => (
                <ResultRow key={b.type} def={b} index={i} active={i === active} onAdd={add} onHover={setActive} />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center px-4 py-10 text-center">
              <Search className="mb-3 size-5 text-subtle" />
              <p className="text-[13px] font-medium text-fg">No blocks found</p>
              <p className="mt-1 text-[12.5px] leading-snug text-muted">Nothing matches “{q.trim()}”. Try a different word, like “role” or “message”.</p>
              <button type="button" onClick={() => (setQ(''), inputRef.current?.focus())} className="mt-3 h-7 rounded-md px-2 text-[12.5px] font-medium text-fg transition-colors hover:bg-surface-2">
                Clear search
              </button>
            </div>
          )
        ) : (
          <>
            {sections.map((s, si) => (
              <div key={s.id}>
                {/* "Suggested" leads the list, right after "Start" while the flow still needs a trigger */}
                {si === (sections[0].id === 'start' ? 1 : 0) && suggested.length > 0 && (
                  <section className={cn(si > 0 && 'mt-2')}>
                    <h3 className={cn(sectionLabelCls, 'flex h-7 items-center')}>Suggested</h3>
                    {suggested.map((b) => (
                      <BlockRow key={b.type} def={b} onAdd={add} />
                    ))}
                  </section>
                )}
                <section className={cn((si > 0 || sections[0].id !== 'start') && 'mt-2')}>
                  <h3 className={cn(sectionLabelCls, 'flex h-7 items-center')}>{s.label}</h3>
                  {s.categories.map((c) => {
                    const open = expanded.includes(c.id);
                    return (
                      <div key={c.id}>
                        <button
                          type="button"
                          onClick={() => toggle(c.id)}
                          aria-expanded={open}
                          className="group flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-fg transition-colors duration-150 hover:bg-surface-2"
                        >
                          <BlockIcon name={c.icon} className="size-4 shrink-0 text-muted transition-colors group-hover:text-fg" />
                          <span className="flex-1">{c.label}</span>
                          <span className="text-[12px] text-subtle tabular-nums">{c.items.length}</span>
                          <ChevronRight className={cn('size-3.5 shrink-0 text-subtle transition-transform duration-150', open && 'rotate-90')} />
                        </button>
                        {open && (
                          <div className="pb-1 pl-3">
                            {c.items.map((b) => (
                              <BlockRow key={b.type} def={b} onAdd={add} />
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </section>
              </div>
            ))}
          </>
        )}
      </div>
    </aside>
  );
}

/** Single-line block row: unboxed icon + label. Full description on hover (card to the right) and via `title`. */
const BlockRow = memo(function BlockRow({ def, onAdd }: { def: BlockDef; onAdd: (type: string) => void }) {
  return (
    <HoverInfo
      content={
        <>
          <div className="flex items-center gap-2 text-[13px] font-medium text-fg">
            <BlockIcon name={def.icon} className="size-4 shrink-0 text-muted" />
            {def.label}
          </div>
          <p className="mt-1.5 text-[12.5px] leading-snug text-muted">{def.description}</p>
          <p className="mt-2 text-[11.5px] text-muted">Click to add, or drag onto the canvas.</p>
        </>
      }
    >
      <button
        type="button"
        draggable
        onDragStart={(e) => onDragStart(e, def.type)}
        onClick={() => onAdd(def.type)}
        className="group flex h-8 w-full cursor-grab items-center gap-2 rounded-md px-2 text-left text-[13px] text-fg transition-colors duration-150 hover:bg-surface-2 active:cursor-grabbing"
      >
        <BlockIcon name={def.icon} className="size-4 shrink-0 text-muted transition-colors group-hover:text-fg" />
        <span className="min-w-0 flex-1 whitespace-nowrap">{def.label}</span>
      </button>
    </HoverInfo>
  );
});

/** Search result: label + category tag, description on up to two lines. */
const ResultRow = memo(function ResultRow({ def, index, active, onAdd, onHover }: { def: BlockDef; index: number; active: boolean; onAdd: (type: string) => void; onHover: (i: number) => void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      data-index={index}
      draggable
      title={def.description}
      onDragStart={(e) => onDragStart(e, def.type)}
      onClick={() => onAdd(def.type)}
      onMouseMove={() => !active && onHover(index)}
      className={cn('flex w-full cursor-grab items-start gap-2 rounded-md px-2 py-2 text-left transition-colors duration-150 active:cursor-grabbing', active && 'bg-surface-2')}
    >
      <BlockIcon name={def.icon} className={cn('mt-px size-4 shrink-0 transition-colors', active ? 'text-fg' : 'text-muted')} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-[13px] leading-tight font-medium text-fg">{def.label}</span>
          <span className="shrink-0 text-[11px] text-subtle">{CATEGORY_LABEL.get(def.category) ?? def.category}</span>
        </span>
        <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-muted">{def.description}</span>
      </span>
    </button>
  );
});
