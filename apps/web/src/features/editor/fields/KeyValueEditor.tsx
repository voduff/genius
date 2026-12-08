import { Trash2 } from 'lucide-react';
import type { KeyValueItem } from '@genius/shared';
import { cn } from '@/lib/cn';
import type { EditorProps } from './basic';
import { AddButton, controlCls, IconBtn } from './parts';
import { TemplateInput } from './TemplateInput';

const GRID = 'grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_28px] items-center gap-1.5';

export function KeyValueEditor({ value, onChange }: EditorProps) {
  const rows = Array.isArray(value) ? (value as KeyValueItem[]) : [];
  const set = (next: KeyValueItem[]) => onChange(next.length ? next : undefined);
  const update = (i: number, patch: Partial<KeyValueItem>) => set(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="flex flex-col gap-1.5">
      {rows.length > 0 && (
        <div className={cn(GRID, 'text-[12px] font-medium text-muted')}>
          <span>Key</span>
          <span>Value</span>
          <span />
        </div>
      )}
      {rows.map((r, i) => (
        <div key={i} className={GRID}>
          <input value={r.key ?? ''} onChange={(e) => update(i, { key: e.target.value })} placeholder="key" aria-label="Key" spellCheck={false} className={cn(controlCls, 'font-mono text-[12.5px]')} />
          <TemplateInput value={r.value ?? ''} onChange={(v) => update(i, { value: v })} placeholder="value" aria-label="Value" picker={false} />
          <IconBtn title="Remove entry" danger onClick={() => set(rows.filter((_, j) => j !== i))}>
            <Trash2 />
          </IconBtn>
        </div>
      ))}
      <div>
        <AddButton onClick={() => set([...rows, { key: '', value: '' }])}>Add entry</AddButton>
      </div>
    </div>
  );
}
