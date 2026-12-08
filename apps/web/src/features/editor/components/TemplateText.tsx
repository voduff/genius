import { memo } from 'react';
import { cn } from '@/lib/cn';
import { tokenize } from '../lib/templates';

/** Render text with `{templates}` as quiet mono chips. */
export const TemplateText = memo(function TemplateText({ text, className, chipClassName }: { text: string; className?: string; chipClassName?: string }) {
  const segs = tokenize(text);
  return (
    <span className={className}>
      {segs.map((s, i) =>
        s.kind === 'text' ? (
          <span key={i}>{s.text}</span>
        ) : (
          <span key={i} className={cn('rounded-[4px] bg-surface-3 px-1 py-px font-mono text-[0.92em] text-fg/80', chipClassName)}>
            {s.text.replace(/^\{\s*/, '').replace(/\s*\}$/, '')}
          </span>
        ),
      )}
    </span>
  );
});
