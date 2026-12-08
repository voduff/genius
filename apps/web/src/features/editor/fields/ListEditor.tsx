import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Copy, Trash2 } from 'lucide-react';
import type { FieldDef } from '@genius/shared';
import { cn } from '@/lib/cn';
import { clone, defaultsFor } from '../lib/graph';
import type { EditorProps } from './basic';
import { FieldsForm } from './FieldsForm';
import { AddButton, IconBtn, itemCls } from './parts';

export { IconBtn } from './parts';

let keySeq = 0;
const newKey = () => `li${++keySeq}`;

const TITLE_TYPES = new Set(['text', 'textarea', 'variable', 'select', 'channel', 'role', 'user', 'emoji']);

function itemTitle(item: Record<string, unknown>, fields: FieldDef[]): string | null {
  for (const f of fields) {
    if (!TITLE_TYPES.has(f.type)) continue;
    const v = item?.[f.key];
    if (typeof v === 'string' && v.trim()) return f.type === 'select' ? (f.options?.find((o) => o.value === v)?.label ?? v) : v.trim();
  }
  const embed = fields.find((f) => f.type === 'embed');
  if (embed) {
    const e = item?.[embed.key] as { title?: string; description?: string } | undefined;
    if (e?.title || e?.description) return (e.title || e.description)!;
  }
  return null;
}

export function ListEditor({ field, value, onChange }: EditorProps) {
  const items = Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
  const itemFields = field.itemFields ?? [];
  const noun = (field.itemLabel?.replace(/^add\s+(an?\s+)?/i, '') || 'item').replace(/^\w/, (c) => c.toUpperCase());
  const max = field.maxItems ?? Infinity;

  // stable keys parallel to items (so collapse state survives reorder)
  const keys = useRef<string[]>([]);
  if (keys.current.length !== items.length) {
    keys.current = items.map((_, i) => keys.current[i] ?? newKey());
  }
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(items.length > 3 ? keys.current : []));

  const set = (next: Record<string, unknown>[], nextKeys: string[]) => {
    keys.current = nextKeys;
    onChange(next);
  };
  const add = () => {
    const k = newKey();
    set([...items, defaultsFor(itemFields)], [...keys.current, k]);
  };
  const remove = (i: number) => set(items.filter((_, j) => j !== i), keys.current.filter((_, j) => j !== i));
  const duplicate = (i: number) => {
    const k = newKey();
    const next = [...items];
    next.splice(i + 1, 0, clone(items[i]));
    const nk = [...keys.current];
    nk.splice(i + 1, 0, k);
    set(next, nk);
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    const nk = [...keys.current];
    [nk[i], nk[j]] = [nk[j], nk[i]];
    set(next, nk);
  };
  const update = (i: number, key: string, v: unknown) => {
    const next = items.map((it, j) => {
      if (j !== i) return it;
      const o = { ...it };
      if (v === undefined) delete o[key];
      else o[key] = v;
      return o;
    });
    onChange(next);
  };
  const toggle = (k: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <div className="flex flex-col gap-1.5">
      {items.map((item, i) => {
        const k = keys.current[i];
        const open = !collapsed.has(k);
        const title = itemTitle(item, itemFields);
        return (
          <div key={k} className={cn('group/item', itemCls)}>
            <div className="flex h-8 items-center pr-0.5">
              <button type="button" onClick={() => toggle(k)} aria-expanded={open} className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-lg pr-1 pl-2 text-left text-[12.5px]">
                <ChevronRight className={cn('size-3.5 shrink-0 text-muted transition-transform duration-150', open && 'rotate-90')} />
                <span className="shrink-0 text-muted tabular-nums">{i + 1}</span>
                <span className={cn('min-w-0 truncate font-medium', title ? 'text-fg' : 'text-muted')} title={title ?? undefined}>
                  {title ?? noun}
                </span>
              </button>
              <div className="flex shrink-0 items-center opacity-0 transition-opacity duration-150 group-hover/item:opacity-100 focus-within:opacity-100">
                <IconBtn title="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp />
                </IconBtn>
                <IconBtn title="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown />
                </IconBtn>
                <IconBtn title="Duplicate" disabled={items.length >= max} onClick={() => duplicate(i)}>
                  <Copy />
                </IconBtn>
                <IconBtn title="Remove" danger onClick={() => remove(i)}>
                  <Trash2 />
                </IconBtn>
              </div>
            </div>
            {open && (
              <div className="px-3 pt-1 pb-3">
                <FieldsForm nested fields={itemFields} value={item ?? {}} onChange={(key, v) => update(i, key, v)} />
              </div>
            )}
          </div>
        );
      })}
      <div className="flex items-center justify-between">
        <AddButton onClick={add} disabled={items.length >= max}>
          {field.itemLabel ?? `Add ${noun.toLowerCase()}`}
        </AddButton>
        {Number.isFinite(max) && items.length > 0 && (
          <span className="text-[11.5px] text-muted tabular-nums">
            {items.length}/{max}
          </span>
        )}
      </div>
    </div>
  );
}
