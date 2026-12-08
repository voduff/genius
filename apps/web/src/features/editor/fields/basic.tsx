import { useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { FieldDef } from '@genius/shared';
import { Select, Switch } from '@/components/ui';
import { cn } from '@/lib/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../components/Popover';
import { coerceNumberInput, formatSeconds, IDENT_RE, parseDuration } from '../lib/fields';
import { checkCls, hintCls, popEmptyCls, popRowCls, popSearchCls, popSearchInputCls } from './parts';
import { TemplateInput } from './TemplateInput';

export interface EditorProps<T = unknown> {
  field: FieldDef;
  value: T;
  onChange: (v: T | undefined) => void;
  invalid?: boolean;
  id?: string;
}

const str = (v: unknown) => (v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** 32px native select matching the other controls. */
export const selectCls = 'h-8 px-2.5 pr-8 text-[13px] duration-150';
const errorCls = 'text-[11.5px] leading-snug text-danger';

export function NumberEditor({ field, value, onChange, invalid, id }: EditorProps) {
  const n = typeof value === 'number' ? value : null;
  const outOfRange = n !== null && ((field.min !== undefined && n < field.min) || (field.max !== undefined && n > field.max));
  return (
    <div className="flex flex-col gap-1.5">
      <TemplateInput
        id={id}
        value={str(value)}
        onChange={(raw) => onChange(coerceNumberInput(raw))}
        placeholder={field.placeholder ?? (field.min !== undefined || field.max !== undefined ? `${field.min ?? '…'} – ${field.max ?? '…'}` : '0')}
        templatable={field.templatable !== false}
        invalid={invalid || outOfRange}
        inputClassName="tabular-nums"
      />
      {outOfRange && (
        <p className={errorCls}>
          Must be between {field.min ?? '−∞'} and {field.max ?? '∞'}.
        </p>
      )}
    </div>
  );
}

export function DurationEditor({ field, value, onChange, invalid, id }: EditorProps) {
  const secs = parseDuration(value);
  return (
    <div className="flex flex-col gap-1.5">
      <TemplateInput
        id={id}
        value={str(value)}
        onChange={(raw) => onChange(coerceNumberInput(raw))}
        placeholder={field.placeholder ?? '10m'}
        templatable={field.templatable !== false}
        invalid={invalid}
      />
      <p className={hintCls}>
        {secs !== null && str(value).trim() ? (
          <>
            = <span className="text-fg tabular-nums">{formatSeconds(secs)}</span>
          </>
        ) : (
          <>e.g. 45 (seconds), 10m, 1h30m, 2d</>
        )}
      </p>
    </div>
  );
}

export function BooleanEditor({ value, onChange, id }: EditorProps) {
  return <Switch id={id} checked={!!value} onCheckedChange={(c) => onChange(c)} />;
}

export function SelectEditor({ field, value, onChange, invalid, id }: EditorProps) {
  const options = field.options ?? [];
  const current = typeof value === 'string' ? value : '';
  const segmented = options.length > 1 && options.length <= 3 && options.reduce((s, o) => s + o.label.length, 0) <= 30;
  const desc = options.find((o) => o.value === current)?.description;
  return (
    <div className="flex flex-col gap-1.5">
      {segmented ? (
        <div role="radiogroup" id={id} className="flex h-8 gap-0.5 rounded-lg border border-border bg-surface p-0.5">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={o.value === current}
              onClick={() => onChange(o.value)}
              className={cn(
                'flex-1 rounded-md px-2 text-[12.5px] font-medium whitespace-nowrap transition-colors duration-150',
                o.value === current ? 'bg-surface-3 text-fg shadow-sm' : 'text-muted hover:text-fg',
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      ) : (
        <Select id={id} value={current} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value || undefined)} className={selectCls}>
          {(!field.required || !current) && <option value="">{field.placeholder ?? (field.required ? 'Select…' : '—')}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
          {current && !options.some((o) => o.value === current) && <option value={current}>{current}</option>}
        </Select>
      )}
      {desc && <p className={hintCls}>{desc}</p>}
    </div>
  );
}

export function MultiSelectEditor({ field, value, onChange, id }: EditorProps) {
  const options = field.options ?? [];
  const selected = Array.isArray(value) ? (value as string[]) : [];
  const toggle = (v: string) => {
    const next = selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v];
    onChange(next.length ? next : undefined);
  };
  const [q, setQ] = useState('');

  if (options.length <= 8) {
    return (
      <div id={id} className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = selected.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              title={o.description}
              aria-pressed={on}
              onClick={() => toggle(o.value)}
              className={cn(
                'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[12.5px] whitespace-nowrap transition-colors duration-150',
                on ? 'border-fg/40 bg-fg/[0.07] text-fg' : 'border-border bg-surface text-muted hover:border-border-strong hover:text-fg',
              )}
            >
              {on && <Check className="size-3" />}
              {o.label}
            </button>
          );
        })}
      </div>
    );
  }

  const filtered = options.filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase()) || o.value.toLowerCase().includes(q.toLowerCase()));
  return (
    <Popover onOpenChange={(o) => !o && setQ('')}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          className="flex min-h-8 w-full flex-wrap items-center gap-1 rounded-lg border border-border bg-surface py-[3px] pr-2 pl-[3px] text-left text-[13px] transition-colors duration-150 hover:border-border-strong data-[state=open]:border-ring"
        >
          {selected.length === 0 && <span className="pl-[7px] text-subtle">{field.placeholder ?? 'Select…'}</span>}
          {selected.map((v) => (
            <span key={v} className="inline-flex h-6 items-center gap-0.5 rounded-md bg-surface-2 pr-0.5 pl-2 text-[12.5px]">
              {options.find((o) => o.value === v)?.label ?? v}
              <span
                role="button"
                aria-label="Remove"
                className="flex size-5 items-center justify-center rounded text-muted hover:bg-surface-3 hover:text-fg"
                onClick={(e) => {
                  e.stopPropagation();
                  toggle(v);
                }}
              >
                <X className="size-3" />
              </span>
            </span>
          ))}
          <ChevronDown className="ml-auto size-4 shrink-0 text-subtle" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[240px] p-0">
        <div className={popSearchCls}>
          <Search />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className={popSearchInputCls} />
        </div>
        <div className="max-h-[264px] overflow-y-auto p-1">
          {filtered.map((o) => {
            const on = selected.includes(o.value);
            return (
              <button key={o.value} type="button" onClick={() => toggle(o.value)} className={cn(popRowCls, 'hover:bg-surface-2')}>
                <span className={checkCls(on)}>{on && <Check className="size-3" />}</span>
                <span className="shrink-0">{o.label}</span>
                {o.description && (
                  <span className="ml-auto min-w-0 truncate pl-2 text-right text-[11.5px] text-muted" title={o.description}>
                    {o.description}
                  </span>
                )}
              </button>
            );
          })}
          {!filtered.length && <p className={popEmptyCls}>No matches.</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const SWATCHES = ['#5865F2', '#57F287', '#FEE75C', '#EB459E', '#ED4245', '#3498DB', '#9B59B6', '#E67E22', '#1ABC9C', '#95A5A6', '#FFFFFF', '#23272A'];

export function ColorEditor({ field, value, onChange, invalid, id }: EditorProps) {
  const v = str(value);
  const isHex = /^#[0-9a-f]{6}$/i.test(v);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <label
          className="relative size-8 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-border transition-colors duration-150 hover:border-border-strong focus-within:border-ring"
          style={{ background: isHex ? v : 'repeating-conic-gradient(var(--surface-3) 0 25%, var(--surface) 0 50%) 50% / 10px 10px' }}
          title="Pick colour"
        >
          <input type="color" aria-label="Pick colour" className="absolute inset-0 cursor-pointer opacity-0" value={isHex ? v : '#5865f2'} onChange={(e) => onChange(e.target.value)} />
        </label>
        <TemplateInput id={id} value={v} onChange={(x) => onChange(x || undefined)} placeholder={field.placeholder ?? '#5865F2'} invalid={invalid} className="min-w-0 flex-1" inputClassName="font-mono text-[12.5px]" picker={false} templatable={field.templatable !== false} />
      </div>
      {/* 24px hit targets around 16px swatches; -mx-1 keeps the row optically flush with the controls */}
      <div className="-mx-1 flex flex-wrap">
        {SWATCHES.map((c) => {
          const on = v.toLowerCase() === c.toLowerCase();
          return (
            <button key={c} type="button" title={c} aria-label={c} aria-pressed={on} onClick={() => onChange(c)} className="group/sw flex size-6 items-center justify-center rounded-md">
              <span
                className={cn('size-4 rounded-[5px] border border-fg/15 transition-transform duration-150 group-hover/sw:scale-110', on && 'ring-2 ring-fg ring-offset-1 ring-offset-surface')}
                style={{ background: c }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

const EMOJIS = '👍 👎 ✅ ❌ ⭐ 🔥 🎉 ❤️ 😂 😮 😢 😡 👀 🙏 💯 ✨ 🚀 🎮 🎵 📌 📢 🔔 🔒 🔓 ⚠️ ❓ ❗ 💬 📝 📊 🏆 🎁 🛡️ ⚔️ 🤖 👋 🙌 💡 ⏰ 📅 🟢 🟡 🔴 🔵 ⚪ ⚫ ➕ ➖ ▶️ ⏸️ ⏹️ 🔁'.split(' ');

export function EmojiEditor({ field, value, onChange, invalid, id }: EditorProps) {
  const [open, setOpen] = useState(false);
  const v = str(value);
  return (
    <div className="flex items-center gap-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            title="Pick emoji"
            aria-label="Pick emoji"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-base leading-none transition-colors duration-150 hover:border-border-strong data-[state=open]:border-ring"
          >
            {v && !v.startsWith('{') && !v.startsWith('<') ? v : <span className="opacity-50 grayscale">🙂</span>}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-[272px] p-2">
          <div className="grid grid-cols-8">
            {EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => {
                  onChange(e);
                  setOpen(false);
                }}
                className="flex size-8 items-center justify-center rounded-md text-lg transition-colors duration-100 hover:bg-surface-2"
              >
                {e}
              </button>
            ))}
          </div>
          <p className={cn(hintCls, 'mt-2 px-1 pb-0.5')}>Custom emoji: paste {'<:name:id>'} into the field.</p>
        </PopoverContent>
      </Popover>
      <TemplateInput id={id} value={v} onChange={(x) => onChange(x || undefined)} placeholder={field.placeholder ?? '👍 or <:name:id>'} invalid={invalid} className="min-w-0 flex-1" templatable={field.templatable !== false} />
    </div>
  );
}

export function VariableEditor({ field, value, onChange, invalid, id }: EditorProps) {
  const v = str(value);
  const bad = v !== '' && !IDENT_RE.test(v);
  return (
    <div className="flex flex-col gap-1.5">
      <div
        className={cn(
          'flex h-8 items-center rounded-lg border border-border bg-surface pl-2.5 transition-colors duration-150 hover:border-border-strong focus-within:!border-ring',
          (bad || invalid) && 'border-danger/60 hover:border-danger/70',
        )}
      >
        <span className="font-mono text-[12.5px] text-muted select-none">var.</span>
        <input
          id={id}
          value={v}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={bad || invalid || undefined}
          placeholder={field.placeholder ?? 'name'}
          onChange={(e) => onChange(e.target.value.replace(/\s+/g, '_') || undefined)}
          className="h-full min-w-0 flex-1 bg-transparent pr-2.5 font-mono text-[12.5px] text-fg outline-none placeholder:text-subtle"
        />
      </div>
      {bad ? (
        <p className={errorCls}>Use letters, numbers and underscores; can't start with a number.</p>
      ) : v ? (
        <p className={hintCls}>
          Use later as <code className="rounded bg-surface-2 px-1 py-px font-mono text-[11px] text-fg">{`{var.${v}}`}</code>
        </p>
      ) : null}
    </div>
  );
}
