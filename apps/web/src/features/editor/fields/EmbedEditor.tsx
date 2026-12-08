import { useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Trash2 } from 'lucide-react';
import type { EmbedValue, FieldDef } from '@genius/shared';
import { Switch } from '@/components/ui';
import { cn } from '@/lib/cn';
import { TemplateText } from '../components/TemplateText';
import { ColorEditor, type EditorProps } from './basic';
import { AddButton, IconBtn, itemCls, SubField, SubSection } from './parts';
import { TemplateInput } from './TemplateInput';

type EmbedField = NonNullable<EmbedValue['fields']>[number];

const COLOR_FIELD: FieldDef = { key: 'color', label: 'Color', type: 'color' };

function prune<T extends Record<string, unknown>>(o: T): T | undefined {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === '' || v === false) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const p = prune(v as Record<string, unknown>);
      if (p) out[k] = p;
      continue;
    }
    if (Array.isArray(v) && !v.length) continue;
    out[k] = v;
  }
  return Object.keys(out).length ? (out as T) : undefined;
}

const sectionHint = 'min-w-0 truncate text-[11.5px] font-normal text-muted';

export function EmbedEditor({ value, onChange }: EditorProps) {
  const e: EmbedValue = value && typeof value === 'object' ? (value as EmbedValue) : {};
  const [preview, setPreview] = useState(true);
  const set = (patch: Partial<EmbedValue>) => onChange(prune({ ...e, ...patch } as Record<string, unknown>) ?? undefined);
  const fields = e.fields ?? [];
  const setFields = (f: EmbedField[]) => set({ fields: f });
  const updateField = (i: number, patch: Partial<EmbedField>) => setFields(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const moveField = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= fields.length) return;
    const n = [...fields];
    [n[i], n[j]] = [n[j], n[i]];
    setFields(n);
  };

  return (
    <div className="flex flex-col">
      {/* preview */}
      <div className="mb-1.5 flex flex-col">
        <div className="-mr-1.5 flex h-8 items-center justify-between">
          <span className="text-[12.5px] font-medium text-muted">Preview</span>
          <IconBtn title={preview ? 'Hide preview' : 'Show preview'} onClick={() => setPreview((p) => !p)}>
            {preview ? <EyeOff /> : <Eye />}
          </IconBtn>
        </div>
        {preview && (
          <div className="overflow-hidden rounded-lg bg-[#313338] p-3">
            <EmbedPreview embed={e} />
          </div>
        )}
      </div>

      <SubSection title="Body" defaultOpen>
        <SubField label="Title" count={e.title?.length} max={256}>
          <TemplateInput value={e.title ?? ''} onChange={(v) => set({ title: v })} placeholder="Embed title" />
        </SubField>
        <SubField label="Description" count={e.description?.length} max={4096}>
          <TemplateInput value={e.description ?? ''} onChange={(v) => set({ description: v })} placeholder="Supports **markdown** and {variables}" multiline rows={3} />
        </SubField>
        <SubField label="Title URL">
          <TemplateInput value={e.url ?? ''} onChange={(v) => set({ url: v })} placeholder="https://…" picker={false} />
        </SubField>
        <SubField label="Color">
          <ColorEditor field={COLOR_FIELD} value={e.color} onChange={(v) => set({ color: v as string | undefined })} />
        </SubField>
      </SubSection>

      <SubSection title="Author" defaultOpen={!!(e.author?.name || e.author?.iconUrl)} hint={e.author?.name ? <span className={sectionHint}>{e.author.name}</span> : null}>
        <SubField label="Name" count={e.author?.name?.length} max={256}>
          <TemplateInput value={e.author?.name ?? ''} onChange={(v) => set({ author: { ...e.author, name: v } })} placeholder="{user.displayName}" />
        </SubField>
        <SubField label="Icon URL">
          <TemplateInput value={e.author?.iconUrl ?? ''} onChange={(v) => set({ author: { ...e.author, iconUrl: v } })} placeholder="{user.avatarUrl}" />
        </SubField>
        <SubField label="Link">
          <TemplateInput value={e.author?.url ?? ''} onChange={(v) => set({ author: { ...e.author, url: v } })} placeholder="https://…" picker={false} />
        </SubField>
      </SubSection>

      <SubSection title="Fields" defaultOpen={fields.length > 0} hint={fields.length ? <span className={cn(sectionHint, 'tabular-nums')}>{fields.length}/25</span> : null}>
        {fields.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {fields.map((f, i) => (
              <div key={i} className={cn(itemCls, 'flex flex-col gap-1.5 px-3 pb-3')}>
                <div className="-mr-2.5 flex h-8 items-center">
                  <span className="flex-1 text-[12.5px] font-medium text-muted">Field {i + 1}</span>
                  <label className="mr-1.5 flex h-7 cursor-pointer items-center gap-1.5 text-[12px] text-muted">
                    Inline <Switch checked={!!f.inline} onCheckedChange={(c) => updateField(i, { inline: c || undefined })} className="scale-[0.8]" />
                  </label>
                  <IconBtn title="Move up" disabled={i === 0} onClick={() => moveField(i, -1)}>
                    <ArrowUp />
                  </IconBtn>
                  <IconBtn title="Move down" disabled={i === fields.length - 1} onClick={() => moveField(i, 1)}>
                    <ArrowDown />
                  </IconBtn>
                  <IconBtn title="Remove field" danger onClick={() => setFields(fields.filter((_, j) => j !== i))}>
                    <Trash2 />
                  </IconBtn>
                </div>
                <TemplateInput value={f.name ?? ''} onChange={(v) => updateField(i, { name: v })} placeholder="Name" aria-label={`Field ${i + 1} name`} />
                <TemplateInput value={f.value ?? ''} onChange={(v) => updateField(i, { value: v })} placeholder="Value" aria-label={`Field ${i + 1} value`} multiline rows={1} />
              </div>
            ))}
          </div>
        )}
        <div>
          <AddButton disabled={fields.length >= 25} onClick={() => setFields([...fields, { name: '', value: '', inline: false }])}>
            Add field
          </AddButton>
        </div>
      </SubSection>

      <SubSection title="Images" defaultOpen={!!(e.thumbnailUrl || e.imageUrl)}>
        <SubField label="Thumbnail URL">
          <TemplateInput value={e.thumbnailUrl ?? ''} onChange={(v) => set({ thumbnailUrl: v })} placeholder="https://… (small, top right)" />
        </SubField>
        <SubField label="Image URL">
          <TemplateInput value={e.imageUrl ?? ''} onChange={(v) => set({ imageUrl: v })} placeholder="https://… (large, bottom)" />
        </SubField>
      </SubSection>

      <SubSection title="Footer" defaultOpen={!!(e.footer?.text || e.timestamp)}>
        <SubField label="Text" count={e.footer?.text?.length} max={2048}>
          <TemplateInput value={e.footer?.text ?? ''} onChange={(v) => set({ footer: { ...e.footer, text: v } })} placeholder="Footer text" />
        </SubField>
        <SubField label="Icon URL">
          <TemplateInput value={e.footer?.iconUrl ?? ''} onChange={(v) => set({ footer: { ...e.footer, iconUrl: v } })} placeholder="https://…" />
        </SubField>
        <label className="flex h-8 cursor-pointer items-center justify-between text-[13px] text-fg">
          Show timestamp
          <Switch checked={!!e.timestamp} onCheckedChange={(c) => set({ timestamp: c })} />
        </label>
      </SubSection>
    </div>
  );
}

/* ───────── Discord-style preview ───────── */

const chip = 'bg-white/10 text-[#c9cdfb] ring-0 rounded px-1';

function isUrl(s?: string) {
  return !!s && /^https?:\/\//.test(s) && !s.includes('{');
}

function ImgOrPlaceholder({ src, className }: { src?: string; className?: string }) {
  if (!src) return null;
  if (isUrl(src)) return <img src={src} alt="" className={cn('object-cover', className)} onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />;
  return <div className={cn('flex items-center justify-center bg-white/5 font-mono text-[9px] text-white/40', className)}>{'{img}'}</div>;
}

export function EmbedPreview({ embed: e }: { embed: EmbedValue }) {
  const color = e.color && /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : '#1e1f22';
  const empty = !e.title && !e.description && !e.author?.name && !e.fields?.length && !e.footer?.text && !e.imageUrl && !e.thumbnailUrl;
  // group inline fields into rows of up to 3
  const rows: EmbedField[][] = [];
  for (const f of e.fields ?? []) {
    const last = rows[rows.length - 1];
    if (f.inline && last && last.length < 3 && last.every((x) => x.inline)) last.push(f);
    else rows.push([f]);
  }
  return (
    <div className="ge-discord flex max-w-[432px] overflow-hidden rounded-[4px] bg-[#2b2d31] text-[14px] leading-[1.375rem] text-[#dbdee1]" style={{ borderLeft: `4px solid ${color}` }}>
      <div className="flex min-w-0 flex-1 gap-3 py-2 pr-3 pl-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          {empty && <p className="text-[13px] text-white/35 italic">Empty embed — add a title or description.</p>}
          {e.author?.name && (
            <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
              {e.author.iconUrl && <ImgOrPlaceholder src={e.author.iconUrl} className="size-6 rounded-full" />}
              <TemplateText text={e.author.name} chipClassName={chip} />
            </div>
          )}
          {e.title && <TemplateText text={e.title} className={cn('block font-semibold', e.url ? 'text-[#00a8fc]' : 'text-white')} chipClassName={chip} />}
          {e.description && <TemplateText text={e.description} className="block text-[13.5px] break-words whitespace-pre-wrap" chipClassName={chip} />}
          {rows.length > 0 && (
            <div className="space-y-1.5 pt-0.5">
              {rows.map((r, i) => (
                <div key={i} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${r.length}, minmax(0, 1fr))` }}>
                  {r.map((f, j) => (
                    <div key={j} className="min-w-0 text-[13px]">
                      <TemplateText text={f.name || '​'} className="block font-semibold text-white" chipClassName={chip} />
                      <TemplateText text={f.value || '​'} className="block break-words whitespace-pre-wrap" chipClassName={chip} />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          {e.imageUrl && <ImgOrPlaceholder src={e.imageUrl} className="mt-2 h-40 w-full rounded" />}
          {(e.footer?.text || e.timestamp) && (
            <div className="flex items-center gap-2 pt-1 text-[11.5px] text-[#b5bac1]">
              {e.footer?.iconUrl && <ImgOrPlaceholder src={e.footer.iconUrl} className="size-5 rounded-full" />}
              {e.footer?.text && <TemplateText text={e.footer.text} chipClassName={chip} />}
              {e.footer?.text && e.timestamp && <span>•</span>}
              {e.timestamp && <span>Today at {new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}
            </div>
          )}
        </div>
        {e.thumbnailUrl && <ImgOrPlaceholder src={e.thumbnailUrl} className="size-20 shrink-0 rounded" />}
      </div>
    </div>
  );
}
