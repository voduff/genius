import { cloneElement, forwardRef, isValidElement, useId, type InputHTMLAttributes, type TextareaHTMLAttributes, type SelectHTMLAttributes, type LabelHTMLAttributes, type ReactElement } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

const field =
  'w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg placeholder:text-subtle transition-[border-color,box-shadow] duration-150 ease-out hover:border-border-strong focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border aria-[invalid=true]:border-danger/60 aria-[invalid=true]:focus-visible:ring-danger/20';

/** Default height 36. Pass `h-8 text-[13px]` for dense toolbars, `h-10` for auth / marketing. */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(field, 'h-9', className)} {...p} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(field, 'min-h-20 py-2 leading-relaxed', className)} {...p} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  return (
    <div className="relative">
      <select ref={ref} className={cn(field, 'h-9 appearance-none pr-8', className)} {...p}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />
    </div>
  );
});

export function Label({ className, ...p }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-[13px] font-medium text-fg', className)} {...p} />;
}

/**
 * Label + control + help/error text. When `children` is a single element without an `id`,
 * one is generated so the label is tied to the control.
 */
export function Field({ label, help, error, children, className }: { label?: React.ReactNode; help?: React.ReactNode; error?: string; children: React.ReactNode; className?: string }) {
  const autoId = useId();
  let control = children;
  let htmlFor: string | undefined;
  if (label && isValidElement(children)) {
    const el = children as ReactElement<{ id?: string }>;
    htmlFor = el.props.id ?? autoId;
    if (!el.props.id) control = cloneElement(el, { id: htmlFor });
  }
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && <Label htmlFor={htmlFor}>{label}</Label>}
      {control}
      {error ? (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : help ? (
        <p className="text-xs leading-5 text-muted">{help}</p>
      ) : null}
    </div>
  );
}
