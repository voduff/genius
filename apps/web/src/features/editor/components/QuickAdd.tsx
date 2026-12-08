import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { BLOCKS, CATEGORIES, type BlockDef } from '@genius/shared';
import { cn } from '@/lib/cn';
import { BlockIcon } from './BlockIcon';
import { panelCls, Shortcut } from './ui';

export interface QuickAction {
  id: string;
  label: string;
  icon: ReactNode;
  shortcut?: string;
  onSelect: () => void;
}

const W = 340;
const H = 420;

const BY_TYPE = new Map(BLOCKS.map((b) => [b.type, b]));

/** Block search floating at a screen point (output "+", connection drop, right-click, ⌘K). */
export function QuickAdd({
  x,
  y,
  onClose,
  onPick,
  allowTriggers,
  triggersOnly,
  title,
  actions,
}: {
  x: number;
  y: number;
  onClose: () => void;
  onPick: (type: string) => void;
  allowTriggers?: boolean;
  triggersOnly?: boolean;
  title?: string;
  actions?: QuickAction[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [search, setSearch] = useState('');
  const [value, setValue] = useState('');

  useLayoutEffect(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setPos({ left: Math.max(12, Math.min(x, vw - W - 12)), top: Math.max(12, Math.min(y, vh - H - 12)) });
  }, [x, y]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const t = setTimeout(() => document.addEventListener('mousedown', down), 0);
    window.addEventListener('keydown', key, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);

  const groups = useMemo(() => {
    const visible = BLOCKS.filter((b) => !b.hidden && (triggersOnly ? b.kind === 'trigger' : allowTriggers || b.kind !== 'trigger'));
    const byCat = new Map<string, BlockDef[]>();
    for (const b of visible) (byCat.get(b.category) ?? byCat.set(b.category, []).get(b.category)!).push(b);
    const known = CATEGORIES.filter((c) => byCat.has(c.id)).map((c) => ({ id: c.id as string, label: c.label, items: byCat.get(c.id)! }));
    const extra = [...byCat.keys()].filter((k) => !CATEGORIES.some((c) => c.id === k)).map((k) => ({ id: k, label: k, items: byCat.get(k)! }));
    return [...known, ...extra];
  }, [allowTriggers, triggersOnly]);

  // description of the highlighted row lives in the footer, so rows stay single-line
  const focused = BY_TYPE.get(value) ?? BY_TYPE.get(value.toLowerCase());

  return createPortal(
    <div ref={ref} role="dialog" aria-label={title ?? 'Add block'} className={cn(panelCls, 'ge-pop fixed z-[70] overflow-hidden')} style={{ left: pos.left, top: pos.top, width: W }}>
      <Command loop value={value} onValueChange={setValue} className="flex flex-col" style={{ maxHeight: H }}>
        <div className="flex h-10 shrink-0 items-center gap-2 px-3">
          <Search className="size-3.5 shrink-0 text-muted" />
          <Command.Input autoFocus value={search} onValueChange={setSearch} placeholder={title ?? 'Search blocks'} className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-subtle" />
          <Shortcut>Esc</Shortcut>
        </div>
        <Command.List className="ge-scroll min-h-0 flex-1 overflow-y-auto px-1 pb-1">
          <Command.Empty className="px-3 py-8 text-center text-[13px] text-muted">No blocks match “{search}”.</Command.Empty>
          {actions && actions.length > 0 && !search && (
            <Command.Group heading="Canvas" className={groupCls}>
              {actions.map((a) => (
                <Command.Item
                  key={a.id}
                  value={`action:${a.id}`}
                  onSelect={() => {
                    a.onSelect();
                    onClose();
                  }}
                  className={itemCls}
                >
                  <span className="flex size-4 shrink-0 items-center justify-center text-muted [&_svg]:size-4">{a.icon}</span>
                  <span className="flex-1">{a.label}</span>
                  {a.shortcut && <Shortcut>{a.shortcut}</Shortcut>}
                </Command.Item>
              ))}
            </Command.Group>
          )}
          {groups.map((g) => (
            <Command.Group key={g.id} heading={g.label} className={groupCls}>
              {g.items.map((b) => (
                <Command.Item
                  key={b.type}
                  value={b.type}
                  keywords={[b.label, b.description, ...(b.keywords ?? [])]}
                  onSelect={() => {
                    onPick(b.type);
                    onClose();
                  }}
                  className={itemCls}
                >
                  <BlockIcon name={b.icon} className="size-4 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1 whitespace-nowrap">{b.label}</span>
                </Command.Item>
              ))}
            </Command.Group>
          ))}
        </Command.List>
        <div className="flex min-h-10 shrink-0 items-center border-t border-border px-3 py-2 text-[12px] leading-snug text-muted">
          {focused ? (
            <span className="line-clamp-2">{focused.description}</span>
          ) : (
            <span className="flex w-full items-center gap-3">
              <span>↑↓ to move</span>
              <span>↵ to choose</span>
            </span>
          )}
        </div>
      </Command>
    </div>,
    document.body,
  );
}

const groupCls =
  '[&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:h-7 [&_[cmdk-group-heading]]:items-center [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-1 [&_[cmdk-group-heading]]:pb-0 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted';
const itemCls = 'flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] text-fg data-[selected=true]:bg-surface-2';
