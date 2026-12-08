import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import { BLOCKS, flowKindForTrigger, type BlockDef } from '@genius/shared';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { BlockIcon } from './BlockIcon';
import { TemplateText } from './TemplateText';
import { IconButton, panelCls, sectionLabelCls } from './ui';

const TRIGGERS = BLOCKS.filter((b) => b.kind === 'trigger' && !b.hidden);

/**
 * "Choose a trigger" — shown centred on an empty flow, and as an overlay when replacing the trigger.
 * Single-line rows on the left; the highlighted trigger is explained on the right.
 */
export function TriggerPicker({ onPick, onClose, hasNodes, replacing }: { onPick: (type: string) => void; onClose?: () => void; hasNodes?: boolean; replacing?: boolean }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const { commands, events, flat } = useMemo(() => {
    const s = q.trim().toLowerCase();
    const filtered = TRIGGERS.filter((t) => !s || [t.label, t.description, t.type, ...(t.keywords ?? [])].join(' ').toLowerCase().includes(s));
    const commands = filtered.filter((t) => flowKindForTrigger(t.type) === 'command');
    const events = filtered.filter((t) => flowKindForTrigger(t.type) === 'event');
    return { commands, events, flat: [...commands, ...events] };
  }, [q]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const current: BlockDef | undefined = flat[Math.min(active, flat.length - 1)];
  const provides = (current?.provides ?? []).filter((p) => !p.path.includes('<')).slice(0, 8);

  const group = (title: string, items: BlockDef[], offset: number) =>
    items.length > 0 && (
      <section className="mb-1">
        <h3 className={cn(sectionLabelCls, 'flex h-7 items-center')}>{title}</h3>
        {items.map((t, i) => {
          const idx = offset + i;
          const on = idx === active;
          return (
            <button
              key={t.type}
              type="button"
              role="option"
              aria-selected={on}
              data-index={idx}
              title={t.description}
              onMouseMove={() => !on && setActive(idx)}
              onFocus={() => setActive(idx)}
              onClick={() => onPick(t.type)}
              className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-fg outline-none transition-colors duration-100', on && 'bg-surface-2')}
            >
              <BlockIcon name={t.icon} className={cn('size-4 shrink-0 transition-colors', on ? 'text-fg' : 'text-muted')} />
              <span className="min-w-0 flex-1 whitespace-nowrap">{t.label}</span>
            </button>
          );
        })}
      </section>
    );

  return (
    <div
      // only the dismissable overlay is a dialog; the inline empty-state must not swallow canvas shortcuts (paste…)
      role={onClose ? 'dialog' : 'group'}
      aria-label="Choose a trigger"
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' && flat.length) {
          e.preventDefault();
          setActive((a) => (a + 1) % flat.length);
        } else if (e.key === 'ArrowUp' && flat.length) {
          e.preventDefault();
          setActive((a) => (a - 1 + flat.length) % flat.length);
        } else if (e.key === 'Enter' && current && (e.target as HTMLElement).tagName === 'INPUT') {
          e.preventDefault();
          onPick(current.type);
        } else if (e.key === 'Escape' && onClose) {
          e.stopPropagation();
          onClose();
        }
      }}
      className={cn(panelCls, 'ge-fade pointer-events-auto flex max-h-[min(560px,calc(100%-48px))] w-[min(680px,calc(100%-48px))] flex-col overflow-hidden')}
    >
      <header className="flex shrink-0 items-start gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">{replacing ? 'Replace the trigger' : 'Choose a trigger'}</h2>
          <p className="mt-1 text-[13px] leading-snug text-muted">
            {replacing
              ? 'Connections are kept where the new trigger has matching outputs; its settings start fresh.'
              : hasNodes
                ? 'This flow has no trigger yet, so it will never run. Pick what should start it.'
                : 'Every flow starts with a trigger: a command people run, or something that happens in a server.'}
          </p>
        </div>
        {onClose && (
          <IconButton label="Close" shortcut="Esc" side="bottom" className="-mt-1 -mr-2" onClick={onClose}>
            <X />
          </IconButton>
        )}
      </header>

      <div className="shrink-0 px-3 pb-2">
        <div className="flex h-8 items-center gap-2 rounded-lg bg-surface-2 px-2.5 ring-1 ring-transparent transition-shadow duration-150 focus-within:ring-ring">
          <Search className="size-3.5 shrink-0 text-muted" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search triggers" aria-label="Search triggers" spellCheck={false} className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-subtle" />
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div ref={listRef} role="listbox" aria-label="Triggers" className="ge-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3 sm:max-w-[288px]">
          {group('Commands', commands, 0)}
          {group('Events', events, commands.length)}
          {!flat.length && (
            <div className="px-2 py-10 text-center">
              <p className="text-[13px] font-medium text-fg">No triggers found</p>
              <p className="mt-1 text-[12.5px] text-muted">Nothing matches “{q.trim()}”.</p>
            </div>
          )}
        </div>

        {/* detail of the highlighted trigger */}
        <div className="mr-3 mb-3 hidden min-w-0 flex-1 flex-col rounded-lg bg-surface-2/70 p-4 sm:flex">
          {current ? (
            <>
              <div className="flex items-center gap-2">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-fg">
                  <BlockIcon name={current.icon} className="size-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] leading-tight font-semibold">{current.label}</div>
                  <div className="mt-0.5 text-[12px] text-muted">{flowKindForTrigger(current.type) === 'command' ? 'Command' : 'Event'}</div>
                </div>
              </div>
              <p className="mt-3 text-[13px] leading-relaxed text-muted">{current.description}</p>
              {provides.length > 0 && (
                <div className="mt-4 min-h-0 overflow-hidden">
                  <div className="text-[11px] font-medium text-muted">Gives your blocks</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {provides.map((p) => (
                      <span key={p.path} title={p.description}>
                        <TemplateText text={`{${p.path}}`} chipClassName="text-[11.5px]" />
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-auto flex justify-end pt-4">
                <Button variant="primary" size="sm" onClick={() => onPick(current.type)}>
                  Use this trigger <CornerDownLeft className="!size-3.5 opacity-70" />
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
