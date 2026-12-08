import { useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../components/Popover';
import { humanizePermission, PERMISSION_GROUPS } from '../lib/permissions';
import type { EditorProps } from './basic';
import { AddButton, checkCls, popEmptyCls, popHeadingCls, popRowCls, popSearchCls, popSearchInputCls } from './parts';

export function PermissionsEditor({ value, onChange, id }: EditorProps) {
  const selected = Array.isArray(value) ? (value as string[]) : [];
  const [q, setQ] = useState('');
  const toggle = (p: string) => {
    const next = selected.includes(p) ? selected.filter((x) => x !== p) : [...selected, p];
    onChange(next.length ? next : undefined);
  };
  const query = q.trim().toLowerCase().replace(/\s+/g, '');
  const groups = PERMISSION_GROUPS.map((g) => ({ ...g, perms: g.perms.filter((p) => !query || p.toLowerCase().includes(query)) })).filter((g) => g.perms.length);

  return (
    <div className="flex flex-col gap-1.5">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((p) => (
            <span key={p} className="inline-flex h-7 items-center gap-0.5 rounded-md bg-surface-2 pr-0.5 pl-2 text-[12.5px] text-fg">
              {humanizePermission(p)}
              <button
                type="button"
                onClick={() => toggle(p)}
                title={`Remove ${humanizePermission(p)}`}
                aria-label={`Remove ${humanizePermission(p)}`}
                className="flex size-6 items-center justify-center rounded text-muted transition-colors duration-150 hover:bg-surface-3 hover:text-fg"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <Popover onOpenChange={(o) => !o && setQ('')}>
        <div>
          <PopoverTrigger asChild>
            <AddButton id={id} className="data-[state=open]:bg-surface-2 data-[state=open]:text-fg">
              {selected.length ? 'Edit permissions' : 'Add permissions'}
            </AddButton>
          </PopoverTrigger>
        </div>
        <PopoverContent className="w-[300px] p-0">
          <div className={popSearchCls}>
            <Search />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search permissions…" className={popSearchInputCls} />
            {selected.length > 0 && (
              <button type="button" onClick={() => onChange(undefined)} className="-mr-1.5 flex h-6 shrink-0 items-center rounded-md px-1.5 text-[12px] text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg">
                Clear
              </button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto p-1">
            {groups.map((g) => (
              <div key={g.label} className="pb-1">
                <div className={popHeadingCls}>{g.label}</div>
                {g.perms.map((p) => {
                  const on = selected.includes(p);
                  return (
                    <button key={p} type="button" aria-pressed={on} onClick={() => toggle(p)} className={cn(popRowCls, 'hover:bg-surface-2')}>
                      <span className={checkCls(on)}>{on && <Check className="size-3" />}</span>
                      <span>{humanizePermission(p)}</span>
                      {p === 'Administrator' && <span className="ml-auto shrink-0 text-[11px] text-warning">Grants everything</span>}
                    </button>
                  );
                })}
              </div>
            ))}
            {!groups.length && <p className={popEmptyCls}>No permissions match.</p>}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
