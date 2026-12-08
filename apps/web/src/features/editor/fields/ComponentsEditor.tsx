import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ExternalLink, ListPlus, MousePointerClick, Trash2 } from 'lucide-react';
import type { ButtonComponentValue, ComponentRowValue, ComponentValue, FieldDef, SelectMenuComponentValue } from '@genius/shared';
import { Select, Switch } from '@/components/ui';
import { cn } from '@/lib/cn';
import { TemplateText } from '../components/TemplateText';
import { EmojiEditor, NumberEditor, selectCls, type EditorProps } from './basic';
import { AddButton, controlCls, hintCls, IconBtn, itemCls, SubField } from './parts';
import { TemplateInput } from './TemplateInput';

const MAX_ROWS = 5;
const MAX_BUTTONS = 5;

const BUTTON_STYLES: { value: ButtonComponentValue['style']; label: string }[] = [
  { value: 'primary', label: 'Primary (blurple)' },
  { value: 'secondary', label: 'Secondary (grey)' },
  { value: 'success', label: 'Success (green)' },
  { value: 'danger', label: 'Danger (red)' },
  { value: 'link', label: 'Link (opens URL)' },
];

const MENU_TYPES: { value: SelectMenuComponentValue['menuType']; label: string }[] = [
  { value: 'string', label: 'Custom options' },
  { value: 'user', label: 'Users' },
  { value: 'role', label: 'Roles' },
  { value: 'channel', label: 'Channels' },
  { value: 'mentionable', label: 'Users & roles' },
];

const EMOJI_FIELD: FieldDef = { key: 'emoji', label: 'Emoji', type: 'emoji' };
const NUM = (key: string, label: string, min: number, max: number): FieldDef => ({ key, label, type: 'number', min, max, templatable: false });

function countIds(rows: ComponentRowValue[]) {
  return rows.reduce((s, r) => s + (r.components?.length ?? 0), 0);
}

const switchRowCls = 'flex h-8 cursor-pointer items-center justify-between text-[13px] text-fg';

export function ComponentsEditor({ value, onChange }: EditorProps) {
  const rows = Array.isArray(value) ? (value as ComponentRowValue[]) : [];
  const set = (next: ComponentRowValue[]) => onChange(next.length ? next : undefined);
  const setRow = (i: number, row: ComponentRowValue) => set(rows.map((r, j) => (j === i ? row : r)));
  const moveRow = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const n = [...rows];
    [n[i], n[j]] = [n[j], n[i]];
    set(n);
  };
  const addButtonRow = () => set([...rows, { components: [newButton(countIds(rows) + 1)] }]);
  const addSelectRow = () =>
    set([...rows, { components: [{ kind: 'select', menuType: 'string', customId: `menu_${countIds(rows) + 1}`, placeholder: 'Make a selection', options: [{ label: 'Option 1', value: 'option_1' }] }] }]);

  return (
    <div className="flex flex-col gap-1.5">
      {rows.length > 0 && (
        <div className="overflow-hidden rounded-lg bg-[#313338] p-3">
          <ComponentsPreview rows={rows} />
        </div>
      )}
      {rows.map((row, i) => {
        const isSelect = row.components?.[0]?.kind === 'select';
        return (
          <div key={i} className={itemCls}>
            <div className="flex h-8 items-center pr-0.5 pl-3">
              <span className="min-w-0 flex-1 text-[12.5px] font-medium text-muted">
                Row {i + 1} <span className="font-normal">· {isSelect ? 'Select menu' : `Buttons ${row.components?.length ?? 0}/${MAX_BUTTONS}`}</span>
              </span>
              <IconBtn title="Move row up" disabled={i === 0} onClick={() => moveRow(i, -1)}>
                <ArrowUp />
              </IconBtn>
              <IconBtn title="Move row down" disabled={i === rows.length - 1} onClick={() => moveRow(i, 1)}>
                <ArrowDown />
              </IconBtn>
              <IconBtn title="Remove row" danger onClick={() => set(rows.filter((_, j) => j !== i))}>
                <Trash2 />
              </IconBtn>
            </div>
            {isSelect ? (
              <div className="px-3 pt-1 pb-3">
                <SelectMenuEditor value={row.components[0] as SelectMenuComponentValue} onChange={(c) => setRow(i, { components: [c] })} />
              </div>
            ) : (
              <div className="flex flex-col px-1 pb-1">
                {(row.components ?? []).map((c, j) => (
                  <ButtonEditor
                    key={j}
                    value={c as ButtonComponentValue}
                    index={j}
                    onChange={(b) => setRow(i, { components: row.components.map((x, k) => (k === j ? b : x)) })}
                    onRemove={() => {
                      const comps = row.components.filter((_, k) => k !== j);
                      if (comps.length) setRow(i, { components: comps });
                      else set(rows.filter((_, k) => k !== i));
                    }}
                  />
                ))}
                <div className="pl-2">
                  <AddButton className="ml-0 hover:bg-surface-3" disabled={(row.components?.length ?? 0) >= MAX_BUTTONS} onClick={() => setRow(i, { components: [...(row.components ?? []), newButton(countIds(rows) + 1)] })}>
                    Add button
                  </AddButton>
                </div>
              </div>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-x-3">
        <AddButton icon={<MousePointerClick />} onClick={addButtonRow} disabled={rows.length >= MAX_ROWS}>
          Add button row
        </AddButton>
        <AddButton icon={<ListPlus />} className="ml-0" onClick={addSelectRow} disabled={rows.length >= MAX_ROWS}>
          Add select menu
        </AddButton>
        {rows.length > 0 && (
          <span className="ml-auto text-[11.5px] text-muted tabular-nums">
            {rows.length}/{MAX_ROWS}
          </span>
        )}
      </div>
    </div>
  );
}

function newButton(n: number): ButtonComponentValue {
  return { kind: 'button', style: 'primary', label: `Button ${n}`, customId: `button_${n}` };
}

/** One button = a 32px disclosure row; its settings open underneath, indented to the label. */
function ButtonEditor({ value: b, index, onChange, onRemove }: { value: ButtonComponentValue; index: number; onChange: (b: ComponentValue) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(!b.label);
  const set = (patch: Partial<ButtonComponentValue>) => onChange({ ...b, ...patch });
  return (
    <div className="group/btn">
      <div className="flex h-8 items-center rounded-md pr-0.5 transition-colors duration-150 hover:bg-surface-3/70">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pr-1 pl-2 text-left text-[12.5px]">
          <ChevronRight className={cn('size-3.5 shrink-0 text-muted transition-transform duration-150', open && 'rotate-90')} />
          <span className={cn('size-2 shrink-0 rounded-full', STYLE_DOT[b.style])} />
          <span className="min-w-0 truncate font-medium text-fg" title={b.label || undefined}>
            {b.emoji ? `${b.emoji} ` : ''}
            {b.label || <span className="font-normal text-muted">Button {index + 1}</span>}
          </span>
          {b.style !== 'link' && b.customId && (
            <span className="ml-auto min-w-0 max-w-[45%] shrink truncate font-mono text-[11px] text-muted" title={b.customId}>
              {b.customId}
            </span>
          )}
        </button>
        <IconBtn title="Remove button" danger onClick={onRemove} className="opacity-0 transition-[opacity,background-color,color] group-focus-within/btn:opacity-100 group-hover/btn:opacity-100">
          <Trash2 />
        </IconBtn>
      </div>
      {open && (
        <div className="flex flex-col gap-3 pt-1.5 pr-2 pb-3 pl-[30px]">
          <SubField label="Style">
            <Select value={b.style} onChange={(e) => set({ style: e.target.value as ButtonComponentValue['style'] })} className={selectCls}>
              {BUTTON_STYLES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </SubField>
          <SubField label="Label" count={b.label?.length} max={80}>
            <TemplateInput value={b.label ?? ''} onChange={(v) => set({ label: v })} placeholder="Click me" maxLength={80} />
          </SubField>
          <SubField label="Emoji">
            <EmojiEditor field={EMOJI_FIELD} value={b.emoji} onChange={(v) => set({ emoji: (v as string) || undefined })} />
          </SubField>
          {b.style === 'link' ? (
            <SubField label="URL">
              <TemplateInput value={b.url ?? ''} onChange={(v) => set({ url: v })} placeholder="https://…" invalid={!b.url} />
            </SubField>
          ) : (
            <SubField label="Custom ID">
              <TemplateInput value={b.customId ?? ''} onChange={(v) => set({ customId: v })} placeholder="confirm_button" inputClassName="font-mono text-[12.5px]" invalid={!b.customId} picker={false} />
              <p className={hintCls}>Match it with a “Button Clicked” trigger.</p>
            </SubField>
          )}
          <label className={switchRowCls}>
            Disabled
            <Switch checked={!!b.disabled} onCheckedChange={(c) => set({ disabled: c || undefined })} />
          </label>
        </div>
      )}
    </div>
  );
}

function SelectMenuEditor({ value: m, onChange }: { value: SelectMenuComponentValue; onChange: (c: ComponentValue) => void }) {
  const set = (patch: Partial<SelectMenuComponentValue>) => onChange({ ...m, ...patch });
  const options = m.options ?? [];
  const setOpt = (i: number, patch: Partial<NonNullable<SelectMenuComponentValue['options']>[number]>) => set({ options: options.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <SubField label="Type">
          <Select value={m.menuType} onChange={(e) => set({ menuType: e.target.value as SelectMenuComponentValue['menuType'] })} className={selectCls}>
            {MENU_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </SubField>
        <SubField label="Custom ID">
          <TemplateInput value={m.customId ?? ''} onChange={(v) => set({ customId: v })} placeholder="menu_id" picker={false} inputClassName="font-mono text-[12.5px]" invalid={!m.customId} />
        </SubField>
        <SubField label="Placeholder" className="col-span-2">
          <TemplateInput value={m.placeholder ?? ''} onChange={(v) => set({ placeholder: v })} placeholder="Make a selection" maxLength={150} />
        </SubField>
        <SubField label="Min selected">
          <NumberEditor field={NUM('minValues', 'Min', 0, 25)} value={m.minValues} onChange={(v) => set({ minValues: v as number | undefined })} />
        </SubField>
        <SubField label="Max selected">
          <NumberEditor field={NUM('maxValues', 'Max', 1, 25)} value={m.maxValues} onChange={(v) => set({ maxValues: v as number | undefined })} />
        </SubField>
      </div>
      {m.menuType === 'string' && (
        <SubField label="Options" count={options.length} max={25}>
          <div className="flex flex-col gap-3">
            {options.map((o, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_28px] gap-x-1 gap-y-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <TemplateInput value={o.label ?? ''} onChange={(v) => setOpt(i, { label: v })} placeholder="Label" aria-label={`Option ${i + 1} label`} className="min-w-0 flex-1" picker={false} />
                  <input value={o.value ?? ''} onChange={(e) => setOpt(i, { value: e.target.value })} placeholder="value" aria-label={`Option ${i + 1} value`} spellCheck={false} className={cn(controlCls, 'w-[38%] shrink-0 font-mono text-[12.5px]')} />
                </div>
                <IconBtn title="Remove option" danger className="mt-0.5" onClick={() => set({ options: options.filter((_, j) => j !== i) })}>
                  <Trash2 />
                </IconBtn>
                <div className="flex min-w-0 items-center gap-1.5">
                  <TemplateInput value={o.description ?? ''} onChange={(v) => setOpt(i, { description: v || undefined })} placeholder="Description (optional)" aria-label={`Option ${i + 1} description`} className="min-w-0 flex-1" picker={false} />
                  <input value={o.emoji ?? ''} onChange={(e) => setOpt(i, { emoji: e.target.value || undefined })} placeholder="🙂" aria-label={`Option ${i + 1} emoji`} className={cn(controlCls, 'w-10 shrink-0 px-0 text-center')} />
                </div>
              </div>
            ))}
            <div>
              <AddButton className="hover:bg-surface-3" disabled={options.length >= 25} onClick={() => set({ options: [...options, { label: `Option ${options.length + 1}`, value: `option_${options.length + 1}` }] })}>
                Add option
              </AddButton>
            </div>
          </div>
        </SubField>
      )}
      <label className={switchRowCls}>
        Disabled
        <Switch checked={!!m.disabled} onCheckedChange={(c) => set({ disabled: c || undefined })} />
      </label>
    </div>
  );
}

/* ───────── Discord-style preview ───────── */

const STYLE_DOT: Record<ButtonComponentValue['style'], string> = {
  primary: 'bg-[#5865f2]',
  secondary: 'bg-[#6d6f78]',
  success: 'bg-[#248046]',
  danger: 'bg-[#da373c]',
  link: 'bg-[#6d6f78]',
};

const STYLE_BG: Record<ButtonComponentValue['style'], string> = {
  primary: 'bg-[#5865f2] hover:bg-[#4752c4]',
  secondary: 'bg-[#4e5058] hover:bg-[#6d6f78]',
  success: 'bg-[#248046] hover:bg-[#1a6334]',
  danger: 'bg-[#da373c] hover:bg-[#a12828]',
  link: 'bg-[#4e5058] hover:bg-[#6d6f78]',
};

const chip = 'bg-white/15 text-white ring-0 rounded px-1';

export function ComponentsPreview({ rows }: { rows: ComponentRowValue[] }) {
  return (
    <div className="ge-discord space-y-2">
      {rows.map((row, i) => (
        <div key={i} className="flex flex-wrap gap-2">
          {(row.components ?? []).map((c, j) =>
            c.kind === 'button' ? (
              <span
                key={j}
                className={cn('inline-flex h-8 min-w-[60px] items-center justify-center gap-1.5 rounded-[3px] px-4 text-[14px] font-medium text-white transition-colors', STYLE_BG[c.style], c.disabled && 'cursor-not-allowed opacity-50')}
              >
                {c.emoji && <span>{c.emoji.startsWith('<') ? '◻︎' : c.emoji}</span>}
                {c.label && <TemplateText text={c.label} chipClassName={chip} />}
                {c.style === 'link' && <ExternalLink className="size-3.5 opacity-80" />}
              </span>
            ) : (
              <span key={j} className={cn('flex h-10 w-full max-w-[400px] items-center justify-between rounded-[4px] border border-[#1e1f22] bg-[#1e1f22] px-3 text-[14px] text-[#949ba4]', c.disabled && 'opacity-50')}>
                <TemplateText text={c.placeholder || 'Make a selection'} chipClassName={chip} />
                <ChevronDown className="size-4" />
              </span>
            ),
          )}
        </div>
      ))}
    </div>
  );
}
