import { useMemo, useState, type ReactNode } from 'react';
import { Command } from 'cmdk';
import { Braces, Search } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../components/Popover';
import type { VarItem } from '../lib/variables';
import { useFieldEnv } from './context';
import { cmdkGroupCls, popEmptyCls, popRowCls, popSearchCls, popSearchInputCls } from './parts';

/** Popover listing every variable available to the current node; picking one calls onPick(path). */
export function VariablePicker({ onPick, children, align = 'end' }: { onPick: (path: string) => void; children: ReactNode; align?: 'start' | 'end' }) {
  const env = useFieldEnv();
  const [open, setOpen] = useState(false);
  const [vars, setVars] = useState<VarItem[]>([]);
  const groups = useMemo(() => {
    const m = new Map<string, VarItem[]>();
    for (const v of vars) (m.get(v.source) ?? m.set(v.source, []).get(v.source)!).push(v);
    return [...m.entries()];
  }, [vars]);

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (o) setVars(env.getVariables());
        setOpen(o);
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-[340px] p-0" onCloseAutoFocus={(e) => e.preventDefault()}>
        <Command loop className="flex max-h-[min(380px,var(--radix-popover-content-available-height))] flex-col">
          <div className={popSearchCls}>
            <Search />
            <Command.Input autoFocus placeholder="Search variables…" className={popSearchInputCls} />
          </div>
          <Command.List className="min-h-0 flex-1 overflow-y-auto p-1">
            <Command.Empty className={popEmptyCls}>No variables found.</Command.Empty>
            {groups.map(([source, items]) => (
              <Command.Group key={source} heading={source} className={cmdkGroupCls}>
                {items.map((v) => (
                  <Command.Item
                    key={v.path}
                    value={v.path}
                    keywords={[v.description, v.source]}
                    onSelect={() => {
                      onPick(v.path);
                      setOpen(false);
                    }}
                    className={`${popRowCls} data-[selected=true]:bg-surface-2`}
                  >
                    <Braces className="size-3.5 shrink-0 text-subtle" />
                    <span className="shrink-0 font-mono text-[12px] text-fg">{v.path}</span>
                    <span className="ml-auto min-w-0 truncate pl-2 text-right text-[11.5px] text-muted" title={v.description}>
                      {v.description}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
          </Command.List>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
