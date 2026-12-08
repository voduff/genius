import { useEffect, useId, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { HelpCircle } from 'lucide-react';
import type { FieldDef } from '@genius/shared';
import { Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { Disclosure } from '../components/ui';
import { fieldValue, isEmptyValue, isFieldVisible } from '../lib/fields';
import { BooleanEditor, ColorEditor, DurationEditor, EmojiEditor, MultiSelectEditor, NumberEditor, SelectEditor, VariableEditor } from './basic';
import { ComponentsEditor } from './ComponentsEditor';
import { EmbedEditor } from './EmbedEditor';
import { KeyValueEditor } from './KeyValueEditor';
import { ListEditor } from './ListEditor';
import { PermissionsEditor } from './PermissionsEditor';
import { SnowflakeEditor } from './SnowflakeEditor';
import { TemplateInput } from './TemplateInput';

export type FieldError = { message: string; severity: 'error' | 'warning' };

export interface FieldsFormProps {
  fields: FieldDef[];
  value: Record<string, unknown>;
  onChange: (key: string, v: unknown) => void;
  /** Validation messages keyed by top-level field key. */
  errors?: Record<string, FieldError>;
  /** Nested forms (list items) render flat: no groups / advanced toggle. */
  nested?: boolean;
  /** Reveal one field (opened from the problems list): scroll to it, focus it, show its error. */
  focus?: { key: string; tick: number } | null;
  onFocusHandled?: () => void;
}

/* ───────── single field editor dispatch ───────── */

export function FieldEditor({ field, value, onChange, invalid, id }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void; invalid?: boolean; id?: string }) {
  const p = { field, value, onChange, invalid, id };
  const s = typeof value === 'string' ? value : value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
  switch (field.type) {
    case 'text':
      return <TemplateInput id={id} value={s} onChange={onChange} placeholder={field.placeholder} templatable={field.templatable !== false} invalid={invalid} />;
    case 'textarea':
      return <TemplateInput id={id} value={s} onChange={onChange} placeholder={field.placeholder} templatable={field.templatable !== false} invalid={invalid} multiline rows={3} />;
    case 'code':
      return <TemplateInput id={id} value={s} onChange={onChange} placeholder={field.placeholder} templatable={field.templatable !== false} invalid={invalid} multiline code rows={5} />;
    case 'number':
      return <NumberEditor {...p} />;
    case 'duration':
      return <DurationEditor {...p} />;
    case 'boolean':
      return <BooleanEditor {...p} />;
    case 'select':
      return <SelectEditor {...p} />;
    case 'multiselect':
      return <MultiSelectEditor {...p} />;
    case 'color':
      return <ColorEditor {...p} />;
    case 'emoji':
      return <EmojiEditor {...p} />;
    case 'variable':
      return <VariableEditor {...p} />;
    case 'keyvalue':
      return <KeyValueEditor {...p} />;
    case 'permissions':
      return <PermissionsEditor {...p} />;
    case 'list':
      return <ListEditor {...p} />;
    case 'embed':
      return <EmbedEditor {...p} />;
    case 'components':
      return <ComponentsEditor {...p} />;
    case 'channel':
    case 'role':
    case 'user':
    case 'guild':
    case 'message':
      return <SnowflakeEditor {...p} />;
    default:
      return <TemplateInput id={id} value={s} onChange={onChange} placeholder={field.placeholder} invalid={invalid} />;
  }
}

/* ───────── row (label + editor + help/error) ───────── */

const helpCls = 'text-[12px] leading-snug text-muted';

function isBlank(v: unknown) {
  return isEmptyValue(v) || (typeof v === 'string' && v.trim() === '');
}

export function FieldRow({
  field,
  value,
  onChange,
  error,
  hideLabel,
  focusTick,
  onFocusHandled,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
  error?: FieldError;
  hideLabel?: boolean;
  /** Changes when this field should be revealed (problems list → field). */
  focusTick?: number;
  onFocusHandled?: () => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  // A required field the user hasn't visited yet is only *tagged* "Required"; it turns into an error after blur.
  const [touched, setTouched] = useState(false);

  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (revealTimer.current && clearTimeout(revealTimer.current)), []);
  useEffect(() => {
    if (!focusTick) return;
    setTouched(true);
    // wait for the popover that sent us here to close and hand focus back, then take it
    revealTimer.current = setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      el.querySelector<HTMLElement>('input:not([type="hidden"]):not([type="color"]), textarea, select, button')?.focus({ preventScroll: true });
    }, 90);
    onFocusHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTick]);

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Element | null;
    // focus moving into this field's own popover (variable picker, channel picker…) is not "leaving" it
    if (next && (e.currentTarget.contains(next) || next.closest?.('[data-radix-popper-content-wrapper]'))) return;
    setTouched(true);
  };

  const requiredEmpty = !!field.required && isBlank(value);
  const quiet = requiredEmpty && !touched;
  const shown = quiet ? undefined : error;
  const invalid = shown?.severity === 'error' || (requiredEmpty && touched);
  const requiredTag = requiredEmpty ? (
    <span className={cn('shrink-0 text-[11px] font-medium transition-colors duration-150', quiet ? 'text-muted' : 'text-danger')}>Required</span>
  ) : null;
  const message = shown ? <p className={cn('text-[12px] leading-snug', shown.severity === 'error' ? 'text-danger' : 'text-warning')}>{shown.message}</p> : null;

  if (field.type === 'boolean') {
    return (
      <div ref={ref} onBlur={onBlur} className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-0.5">
          <label htmlFor={id} className="block cursor-pointer text-[12.5px] font-medium text-fg">
            {field.label}
          </label>
          {field.help && <p className={helpCls}>{field.help}</p>}
          {message}
        </div>
        <FieldEditor field={field} value={value} onChange={onChange} id={id} />
      </div>
    );
  }

  const isBlockish = field.type === 'list' || field.type === 'embed' || field.type === 'components' || field.type === 'keyvalue' || field.type === 'permissions';
  return (
    <div ref={ref} onBlur={onBlur} className="flex flex-col gap-1.5">
      {!hideLabel && (
        <div className="flex min-h-[18px] items-center gap-1.5">
          <label htmlFor={isBlockish ? undefined : id} className="text-[12.5px] font-medium text-fg">
            {field.label}
          </label>
          {field.help && isBlockish && (
            <Tooltip content={<span className="block max-w-64 leading-snug">{field.help}</span>}>
              <button type="button" aria-label={`About ${field.label}`} className="-m-1 rounded-full p-1 text-muted transition-colors hover:text-fg">
                <HelpCircle className="size-3.5" />
              </button>
            </Tooltip>
          )}
          <span className="flex-1" />
          {requiredTag}
        </div>
      )}
      <FieldEditor field={field} value={value} onChange={onChange} invalid={invalid} id={id} />
      {message ?? (field.help && !isBlockish ? <p className={helpCls}>{field.help}</p> : null)}
    </div>
  );
}

/* ───────── collapsible section ───────── */

const dot = <span className="size-1.5 rounded-full bg-danger" aria-label="Has problems" />;

export function Section({ title, children, defaultOpen = true, badge, forceOpen }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean; badge?: ReactNode; forceOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Disclosure title={title} meta={badge} open={open || !!forceOpen} onOpenChange={setOpen}>
      <div className="flex flex-col gap-4 pb-2">{children}</div>
    </Disclosure>
  );
}

/* ───────── form ───────── */

export function FieldsForm({ fields, value, onChange, errors, nested, focus, onFocusHandled }: FieldsFormProps) {
  const obj = value ?? {};
  const visible = fields.filter((f) => isFieldVisible(f, obj, fields));
  const row = (f: FieldDef, hideLabel = false) => (
    <FieldRow
      key={f.key}
      field={f}
      value={fieldValue(f, obj)}
      onChange={(v) => onChange(f.key, v)}
      error={errors?.[f.key]}
      hideLabel={hideLabel}
      focusTick={focus?.key === f.key ? focus.tick : undefined}
      onFocusHandled={onFocusHandled}
    />
  );

  const advancedFields = visible.filter((f) => f.advanced);
  const hasAdvancedIssue = advancedFields.some((f) => errors?.[f.key]);
  const advancedConfigured = advancedFields.filter((f) => !isEmptyValue(obj[f.key]) && obj[f.key] !== f.default && obj[f.key] !== false).length;
  const [showAdvanced, setShowAdvanced] = useState(false);

  if (nested) {
    const single = visible.length === 1 && ['embed', 'components', 'list'].includes(visible[0].type);
    return <div className="flex flex-col gap-3">{visible.map((f) => row(f, single))}</div>;
  }

  const base = visible.filter((f) => !f.advanced && !f.group);
  const groups: { name: string; fields: FieldDef[] }[] = [];
  for (const f of visible) {
    if (f.advanced || !f.group) continue;
    let g = groups.find((x) => x.name === f.group);
    if (!g) groups.push((g = { name: f.group, fields: [] }));
    g.fields.push(f);
  }
  const focusInAdvanced = !!focus && advancedFields.some((f) => f.key === focus.key);
  const advOpen = showAdvanced || hasAdvancedIssue || focusInAdvanced;

  return (
    <div className="flex flex-col gap-4">
      {base.map((f) => row(f))}
      {(groups.length > 0 || advancedFields.length > 0) && (
        <div className="flex flex-col gap-1">
          {groups.map((g) => (
            <Section key={g.name} title={g.name} badge={g.fields.some((f) => errors?.[f.key]) ? dot : null} forceOpen={!!focus && g.fields.some((f) => f.key === focus.key)}>
              {g.fields.map((f) => row(f, g.fields.length === 1 && f.label.trim().toLowerCase() === g.name.trim().toLowerCase()))}
            </Section>
          ))}
          {advancedFields.length > 0 && (
            <Disclosure
              title="Advanced"
              open={advOpen}
              onOpenChange={setShowAdvanced}
              meta={hasAdvancedIssue ? dot : advancedConfigured > 0 ? <span className="text-[12px] font-normal text-muted">{advancedConfigured} set</span> : null}
            >
              <div className="flex flex-col gap-4 pb-2">
                {(() => {
                  const out: ReactNode[] = [];
                  let lastGroup: string | undefined;
                  for (const f of advancedFields) {
                    if (f.group && f.group !== lastGroup) {
                      out.push(
                        <div key={`g-${f.group}`} className="-mb-1 pt-1 text-[11px] font-medium text-muted">
                          {f.group}
                        </div>,
                      );
                    }
                    lastGroup = f.group;
                    out.push(row(f));
                  }
                  return out;
                })()}
              </div>
            </Disclosure>
          )}
        </div>
      )}
    </div>
  );
}
