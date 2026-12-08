import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import { panelCls, Shortcut } from './ui';

export type MenuEntry = { id: string; label: string; icon?: ReactNode; shortcut?: string; danger?: boolean; disabled?: boolean; onSelect: () => void } | { id: string; separator: true } | { id: string; heading: string };

/** Lightweight right-click menu rendered at a screen point. Arrow keys + Enter supported. */
export function ContextMenu({ x, y, entries, onClose }: { x: number; y: number; entries: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const actionable = entries.filter((e): e is Extract<MenuEntry, { onSelect: () => void }> => 'onSelect' in e && !e.disabled);
  const [active, setActive] = useState(-1);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) });
    el.focus();
  }, [x, y]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const t = setTimeout(() => {
      document.addEventListener('mousedown', down);
      document.addEventListener('contextmenu', down);
    }, 0);
    const blur = () => onClose();
    window.addEventListener('blur', blur);
    window.addEventListener('resize', blur);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', down);
      document.removeEventListener('contextmenu', down);
      window.removeEventListener('blur', blur);
      window.removeEventListener('resize', blur);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      tabIndex={-1}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
        else if (e.key === 'ArrowDown') setActive((a) => (a + 1) % actionable.length);
        else if (e.key === 'ArrowUp') setActive((a) => (a <= 0 ? actionable.length - 1 : a - 1));
        else if (e.key === 'Enter' && actionable[active]) {
          actionable[active].onSelect();
          onClose();
        } else return;
        e.preventDefault();
      }}
      className={cn(panelCls, 'ge-pop fixed z-[70] min-w-52 p-1 outline-none')}
      style={pos}
    >
      {entries.map((e) => {
        if ('separator' in e) return <div key={e.id} className="mx-2 my-1 h-px bg-border" />;
        if ('heading' in e)
          return (
            <div key={e.id} className="flex h-7 items-center px-2 text-[11px] font-medium text-muted">
              {e.heading}
            </div>
          );
        const idx = actionable.indexOf(e as (typeof actionable)[number]);
        return (
          <button
            key={e.id}
            type="button"
            role="menuitem"
            disabled={e.disabled}
            onMouseEnter={() => setActive(idx)}
            onClick={() => {
              e.onSelect();
              onClose();
            }}
            className={cn(
              'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none transition-colors duration-100 disabled:opacity-40 [&_svg]:size-4',
              e.danger ? 'text-danger [&_svg]:text-danger' : 'text-fg [&_svg]:text-muted',
              idx === active && idx >= 0 && (e.danger ? 'bg-danger/10' : 'bg-surface-2'),
            )}
          >
            {e.icon}
            <span className="flex-1">{e.label}</span>
            {e.shortcut && <Shortcut className={e.danger ? 'text-danger/70' : undefined}>{e.shortcut}</Shortcut>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
