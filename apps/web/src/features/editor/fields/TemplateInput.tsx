import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Braces, Filter } from 'lucide-react';
import { TEMPLATE_FILTERS } from '@genius/shared';
import { cn } from '@/lib/cn';
import { Popover, PopoverAnchor, PopoverContent } from '../components/Popover';
import { caretContext, caretRect, makeRect, tokenize, type CaretContext } from '../lib/templates';
import type { VarItem } from '../lib/variables';
import { useFieldEnv } from './context';
import { popRowCls } from './parts';
import { VariablePicker } from './VariablePicker';

export interface TemplateInputProps {
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  /** Monospace + Tab indents. */
  code?: boolean;
  placeholder?: string;
  /** false → plain input (no highlighting / autocomplete). */
  templatable?: boolean;
  invalid?: boolean;
  /** Minimum rows for multiline. */
  rows?: number;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
  onBlur?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  id?: string;
  /** Show the "{ }" variable picker button (default: when templatable). */
  picker?: boolean;
  maxLength?: number;
  'aria-label'?: string;
}

type Suggestion = { kind: 'var'; item: VarItem } | { kind: 'filter'; name: string; description: string; example: string; hasArg: boolean };

interface AcState {
  ctx: CaretContext;
  items: Suggestion[];
  index: number;
}

const MAX_ITEMS = 60;
/** Multiline fields grow with their content up to this height, then scroll. */
const MAX_HEIGHT = 420;

function rankVars(vars: VarItem[], q: string): VarItem[] {
  const query = q.toLowerCase();
  if (!query) return vars.slice(0, MAX_ITEMS);
  const scored: { v: VarItem; s: number; i: number }[] = [];
  vars.forEach((v, i) => {
    const p = v.path.toLowerCase();
    let s = -1;
    if (p.startsWith(query)) s = 0;
    else if (p.split('.').some((seg) => seg.startsWith(query))) s = 1;
    else if (p.includes(query)) s = 2;
    else if (v.description.toLowerCase().includes(query)) s = 3;
    if (s >= 0) scored.push({ v, s, i });
  });
  return scored
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, MAX_ITEMS)
    .map((x) => x.v);
}

function filterSuggestions(q: string): Suggestion[] {
  const query = q.toLowerCase();
  return TEMPLATE_FILTERS.filter((f) => !query || f.name.toLowerCase().includes(query))
    .sort((a, b) => Number(!a.name.startsWith(query)) - Number(!b.name.startsWith(query)))
    .map((f) => ({ kind: 'filter' as const, name: f.name, description: f.description, example: f.example, hasArg: new RegExp(`\\|\\s*${f.name}:`).test(f.example) }));
}

/**
 * Template-aware text field. Highlights `{…}` spans (transparent control over a mirror), offers variable
 * autocomplete after `{` and filter autocomplete after `|`, plus a "{ }" picker button.
 */
export const TemplateInput = forwardRef<HTMLInputElement | HTMLTextAreaElement, TemplateInputProps>(function TemplateInput(
  { value, onChange, multiline, code, placeholder, templatable = true, invalid, rows = 3, className, inputClassName, autoFocus, onBlur, onKeyDown, id, picker, maxLength, ...aria },
  forwardedRef,
) {
  const env = useFieldEnv();
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const varsRef = useRef<VarItem[] | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const lastSel = useRef<{ start: number; end: number }>({ start: value.length, end: value.length });
  const dismissedAt = useRef<number | null>(null);
  const anchorRect = useRef<DOMRect>(makeRect(0, 0, 0, 0));
  const virtualRef = useRef({ getBoundingClientRect: () => anchorRect.current });
  const listRef = useRef<HTMLDivElement>(null);
  const [ac, setAc] = useState<AcState | null>(null);

  useImperativeHandle(forwardedRef, () => ref.current!, []);
  const showPicker = picker ?? templatable;
  const mono = !!code;

  /* keep caret where we want it after programmatic edits */
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && pendingCaret.current !== null) {
      el.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  });

  /* auto-grow textarea */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !multiline) return;
    el.style.height = 'auto';
    const full = el.scrollHeight;
    el.style.height = `${Math.min(full, MAX_HEIGHT)}px`;
    el.style.overflowY = full > MAX_HEIGHT ? 'auto' : 'hidden';
    syncScroll();
  }, [value, multiline]);

  const syncScroll = () => {
    const el = ref.current;
    const m = mirrorRef.current;
    if (el && m) {
      m.scrollTop = el.scrollTop;
      m.scrollLeft = el.scrollLeft;
    }
  };

  const getVars = useCallback(() => (varsRef.current ??= env.getVariables()), [env]);

  const refreshAc = useCallback(
    (text: string, caret: number | null) => {
      if (!templatable || caret === null) return setAc(null);
      const ctx = caretContext(text, caret);
      if (!ctx) {
        dismissedAt.current = null;
        return setAc(null);
      }
      if (dismissedAt.current === ctx.from) return setAc(null);
      const items: Suggestion[] = ctx.mode === 'path' ? rankVars(getVars(), ctx.query).map((item) => ({ kind: 'var' as const, item })) : filterSuggestions(ctx.query);
      if (!items.length) return setAc(null);
      const el = ref.current;
      if (el) anchorRect.current = caretRect(el, caret);
      setAc((prev) => ({ ctx, items, index: prev && prev.ctx.from === ctx.from && prev.ctx.mode === ctx.mode ? Math.min(prev.index, items.length - 1) : 0 }));
    },
    [templatable, getVars],
  );

  useEffect(() => {
    if (!ac || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-index="${ac.index}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [ac]);

  const replaceRange = (from: number, to: number, insert: string, caretAfter: number) => {
    const next = value.slice(0, from) + insert + value.slice(to);
    pendingCaret.current = caretAfter;
    onChange(maxLength ? next.slice(0, maxLength) : next);
  };

  const accept = (s: Suggestion) => {
    if (!ac) return;
    const { ctx } = ac;
    let to = ctx.to;
    if (s.kind === 'var') {
      while (to < value.length && /[\w.]/.test(value[to])) to++;
      const rest = value.slice(to);
      const closeMatch = /^\s*\}/.exec(rest);
      const pipeAfter = /^\s*\|/.test(rest);
      const needsClose = !closeMatch && !pipeAfter;
      const insert = s.item.path + (needsClose ? '}' : '');
      const caret = ctx.from + insert.length + (closeMatch ? closeMatch[0].length : 0);
      replaceRange(ctx.from, to, insert, caret);
    } else {
      while (to < value.length && /\w/.test(value[to])) to++;
      const insert = s.name + (s.hasArg ? ':' : '');
      replaceRange(ctx.from, to, insert, ctx.from + insert.length);
    }
    setAc(null);
  };

  const insertAtSelection = (text: string) => {
    const { start, end } = lastSel.current;
    const s = Math.min(start, value.length);
    const e = Math.min(end, value.length);
    replaceRange(s, e, text, s + text.length);
    requestAnimationFrame(() => ref.current?.focus());
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (ac) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setAc({ ...ac, index: (ac.index + d + ac.items.length) % ac.items.length });
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        accept(ac.items[ac.index]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismissedAt.current = ac.ctx.from;
        setAc(null);
        return;
      }
    }
    if (code && e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      if (e.shiftKey) {
        const m = /^( {1,2}|\t)/.exec(value.slice(lineStart));
        if (m) {
          const next = value.slice(0, lineStart) + value.slice(lineStart + m[0].length);
          pendingCaret.current = Math.max(lineStart, start - m[0].length);
          onChange(next);
        }
      } else if (start !== end && value.slice(start, end).includes('\n')) {
        const block = value.slice(lineStart, end).replace(/^/gm, '  ');
        pendingCaret.current = lineStart + block.length;
        onChange(value.slice(0, lineStart) + block + value.slice(end));
      } else replaceRange(start, end, '  ', start + 2);
      return;
    }
    if (!multiline && e.key === 'Enter') e.preventDefault();
    onKeyDown?.(e);
  };

  const remember = () => {
    const el = ref.current;
    if (el) lastSel.current = { start: el.selectionStart ?? value.length, end: el.selectionEnd ?? value.length };
  };

  const segments = useMemo(() => (templatable ? tokenize(value) : []), [value, templatable]);

  // Shared by the control and its highlight mirror — keep both pixel-identical. 30px + 1px border each side = 32px.
  const base = cn(
    'block w-full px-2.5 text-[13px] leading-5',
    mono && 'font-mono text-[12.5px]',
    showPicker && 'pr-8',
    multiline ? 'py-[5px]' : 'h-[30px] py-[5px]',
  );

  const controlProps = {
    id,
    ref,
    value,
    placeholder,
    autoFocus,
    maxLength,
    spellCheck: mono || templatable ? false : undefined,
    'aria-label': aria['aria-label'],
    'aria-invalid': invalid || undefined,
    className: cn(
      base,
      'relative resize-none bg-transparent outline-none placeholder:text-subtle',
      templatable ? 'text-transparent caret-fg' : 'text-fg',
      inputClassName,
    ),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const v = e.target.value;
      const caret = e.target.selectionStart;
      // Typing "|" right after a closing brace moves it inside the expression: {path}| → {path | }
      if (templatable && caret && caret >= 2 && v.slice(caret - 2, caret) === '}|' && caretContext(v, caret - 2)) {
        const next = `${v.slice(0, caret - 2)} | }${v.slice(caret)}`;
        const at = caret - 2 + 3;
        pendingCaret.current = at;
        onChange(next);
        refreshAc(next, at);
        return;
      }
      onChange(v);
      remember();
      refreshAc(v, caret);
    },
    onKeyDown: handleKeyDown,
    onKeyUp: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      remember();
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) refreshAc(value, e.currentTarget.selectionStart);
      syncScroll();
    },
    onClick: (e: React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      remember();
      refreshAc(value, e.currentTarget.selectionStart);
    },
    onSelect: () => {
      remember();
      syncScroll();
    },
    onScroll: syncScroll,
    onFocus: () => {
      varsRef.current = null;
    },
    onBlur: () => {
      remember();
      setAc(null);
      onBlur?.();
    },
  };

  return (
    <div
      ref={wrapRef}
      className={cn(
        'group/tpl relative rounded-lg border border-border bg-surface transition-colors duration-150 hover:border-border-strong focus-within:!border-ring',
        invalid && 'border-danger/60 hover:border-danger/70',
        className,
      )}
    >
      {templatable && (
        <div
          ref={mirrorRef}
          aria-hidden
          className={cn(base, 'pointer-events-none absolute inset-0 overflow-hidden text-fg', multiline ? 'break-words whitespace-pre-wrap' : 'whitespace-pre', inputClassName)}
        >
          {segments.map((s, i) => (
            <span key={i} className={s.kind === 'expr' ? 'ge-tpl-expr' : s.kind === 'open' ? 'ge-tpl-open' : undefined}>
              {s.text}
            </span>
          ))}
          {'​'}
        </div>
      )}
      {multiline ? <textarea rows={rows} {...controlProps} style={{ minHeight: `${rows * 20 + 10}px` }} /> : <input type="text" autoComplete="off" {...controlProps} />}

      {showPicker && (
        <VariablePicker onPick={(path) => insertAtSelection(`{${path}}`)}>
          <button
            type="button"
            tabIndex={-1}
            title="Insert variable"
            aria-label="Insert variable"
            onMouseDown={remember}
            className={cn(
              'absolute right-[3px] flex size-6 items-center justify-center rounded-md font-mono text-[10.5px] tracking-tighter text-muted opacity-60 transition duration-150 hover:bg-surface-2 hover:text-fg hover:opacity-100 group-focus-within/tpl:opacity-100 group-hover/tpl:opacity-100',
              multiline ? 'top-[3px]' : 'top-1/2 -translate-y-1/2',
            )}
          >
            {'{}'}
          </button>
        </VariablePicker>
      )}

      <Popover open={!!ac} onOpenChange={(o) => !o && setAc(null)}>
        <PopoverAnchor virtualRef={virtualRef} />
        {ac && (
          <PopoverContent
            side="bottom"
            align="start"
            sideOffset={4}
            className="w-[320px] p-0"
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => {
              if (wrapRef.current?.contains(e.target as Node)) e.preventDefault();
            }}
          >
            <div ref={listRef} className="max-h-[264px] overflow-y-auto p-1" onMouseDown={(e) => e.preventDefault()}>
              {ac.items.map((s, i) => (
                <div
                  key={s.kind === 'var' ? s.item.path : s.name}
                  data-index={i}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    accept(s);
                  }}
                  onMouseMove={() => ac.index !== i && setAc({ ...ac, index: i })}
                  className={cn(popRowCls, i === ac.index && 'bg-surface-2')}
                >
                  {s.kind === 'var' ? (
                    <>
                      <Braces className="size-3.5 shrink-0 text-subtle" />
                      <span className="shrink-0 font-mono text-[12px] text-fg">{s.item.path}</span>
                      <span className="ml-auto min-w-0 truncate pl-2 text-right text-[11.5px] text-muted" title={s.item.description}>
                        {s.item.source === 'Context' || s.item.source === 'Global' ? s.item.description : s.item.source}
                      </span>
                    </>
                  ) : (
                    <>
                      <Filter className="size-3.5 shrink-0 text-subtle" />
                      <span className="shrink-0 font-mono text-[12px] text-fg">{s.name}</span>
                      <span className="ml-auto min-w-0 truncate pl-2 text-right text-[11.5px] text-muted" title={s.description}>
                        {s.description}
                      </span>
                    </>
                  )}
                </div>
              ))}
            </div>
            <div className="flex h-8 items-center gap-3 border-t border-border px-3 text-[11px] text-muted">
              <span className="font-medium">{ac.ctx.mode === 'filter' ? 'Filters' : 'Variables'}</span>
              <span className="ml-auto">↑↓ navigate</span>
              <span>↵ insert</span>
              <span>esc close</span>
            </div>
          </PopoverContent>
        )}
      </Popover>
    </div>
  );
});
