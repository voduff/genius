import { useState } from 'react';
import { X } from 'lucide-react';

function normalize(t: string) {
  return t.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 24);
}

export function TagsInput({ value, onChange, max = 5, placeholder = 'Add a tag…', suggestions = [], id }: { value: string[]; onChange: (v: string[]) => void; max?: number; placeholder?: string; suggestions?: string[]; id?: string }) {
  const [draft, setDraft] = useState('');
  const full = value.length >= max;

  function add(raw: string) {
    const t = normalize(raw);
    if (!t || value.includes(t) || full) return;
    onChange([...value, t]);
    setDraft('');
  }

  const sugg = suggestions.filter((s) => !value.includes(s) && (!draft || s.includes(normalize(draft)))).slice(0, 8);

  return (
    <div className="space-y-2">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 transition-[border-color,box-shadow] duration-150 ease-out focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25 hover:border-border-strong">
        {value.map((t) => (
          <span key={t} className="inline-flex h-6 items-center gap-0.5 rounded-md bg-surface-2 pr-0.5 pl-2 text-xs font-medium">
            {t}
            <button type="button" className="flex size-5 items-center justify-center rounded text-muted transition-colors hover:bg-surface-3 hover:text-fg" onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Remove ${t}`}>
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          disabled={full}
          onChange={(e) => {
            const v = e.target.value;
            if (/[,\s]$/.test(v)) add(v);
            else setDraft(v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(draft);
            } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => draft && add(draft)}
          placeholder={full ? `Max ${max} tags` : placeholder}
          className="h-6 min-w-24 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-subtle disabled:cursor-not-allowed"
        />
      </div>
      {sugg.length > 0 && !full && (
        <div className="flex flex-wrap items-center gap-1" aria-label="Suggested tags">
          {sugg.map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="h-6 rounded-md px-2 text-xs text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg">
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
