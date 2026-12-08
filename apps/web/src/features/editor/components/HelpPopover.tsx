import { useState } from 'react';
import { ChevronRight, CircleHelp } from 'lucide-react';
import { toast } from 'sonner';
import { GLOBAL_VARIABLES, TEMPLATE_FILTERS } from '@genius/shared';
import { Segmented } from '@/components/ui';
import { cn } from '@/lib/cn';
import { MOD } from '../lib/hooks';
import { CONTEXT_DOCS } from '../lib/variables';
import { Popover, PopoverContent, PopoverTrigger } from './Popover';
import { IconButton, Shortcut } from './ui';

type Tab = 'variables' | 'filters' | 'shortcuts';

const SHORTCUTS: [string, string][] = [
  ['Add block', `${MOD} K`],
  ['Search blocks', '/'],
  ['Undo', `${MOD} Z`],
  ['Redo', `${MOD} ⇧ Z`],
  ['Copy / Cut / Paste', `${MOD} C / X / V`],
  ['Duplicate', `${MOD} D`],
  ['Select all', `${MOD} A`],
  ['Delete selection', '⌫'],
  ['Rename block', 'F2'],
  ['Add to selection', '⇧ click'],
  ['Box select', '⇧ drag'],
  ['Sticky note', '⇧ N'],
  ['Zoom in / out', '+ / −'],
  ['Zoom to 100%', '⇧ 0'],
  ['Fit view', '⇧ 1'],
  ['Close panel / deselect', 'Esc'],
  ['Save now', `${MOD} S`],
];

/** "?" in the canvas toolbar: variables reference, filters, keyboard shortcuts. */
export function HelpPopover() {
  const [tab, setTab] = useState<Tab>('variables');
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton label="Help & reference">
          <CircleHelp />
        </IconButton>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" sideOffset={12} className="flex w-[380px] flex-col p-0">
        <div className="shrink-0 p-2 pb-0">
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            className="flex w-full border-0 bg-surface-2 [&>button]:flex-1 [&>button]:justify-center"
            options={[
              { value: 'variables', label: 'Variables' },
              { value: 'filters', label: 'Filters' },
              { value: 'shortcuts', label: 'Shortcuts' },
            ]}
          />
        </div>
        <div className="ge-scroll h-[min(380px,calc(var(--radix-popover-content-available-height)-48px))] overflow-y-auto p-3">
          {tab === 'variables' && <VariablesTab />}
          {tab === 'filters' && <FiltersTab />}
          {tab === 'shortcuts' && <ShortcutsTab />}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const codeCls = 'rounded bg-surface-2 px-1 py-px font-mono text-[11.5px] text-fg';

function VariablesTab() {
  return (
    <div>
      <p className="mb-3 text-[12.5px] leading-relaxed text-muted">
        Type <code className={codeCls}>{'{'}</code> in any text field to insert a variable. Chain filters with <code className={codeCls}>|</code>, for example{' '}
        <code className={codeCls}>{'{user.username | upper}'}</code>.
      </p>
      <div className="-mx-1">
        {Object.entries(CONTEXT_DOCS).map(([root, items]) => (
          <RootRow key={root} root={root} items={items} />
        ))}
        <RootRow root="option" items={[{ path: 'option.<name>', description: 'Slash-command option value' }]} />
        <RootRow root="var" items={[{ path: 'var.<name>', description: 'Variables saved by earlier blocks' }]} />
        <RootRow root="bot / time" items={GLOBAL_VARIABLES} />
      </div>
    </div>
  );
}

function RootRow({ root, items }: { root: string; items: { path: string; description: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left transition-colors duration-150 hover:bg-surface-2"
      >
        <ChevronRight className={cn('size-3.5 shrink-0 text-muted transition-transform duration-150', open && 'rotate-90')} />
        <code className="font-mono text-[12.5px] text-fg">{root}</code>
        <span className="ml-auto text-[12px] text-subtle tabular-nums">{items.length}</span>
      </button>
      {open && (
        <div className="pb-1 pl-[26px]">
          {items.map((i) => {
            const copyable = !i.path.includes('<');
            return (
              <button
                key={i.path}
                type="button"
                disabled={!copyable}
                title={copyable ? `Copy {${i.path}}` : undefined}
                onClick={() => {
                  void navigator.clipboard?.writeText(`{${i.path}}`);
                  toast.success(`Copied {${i.path}}`);
                }}
                className="flex min-h-7 w-full items-baseline gap-2 rounded-md px-2 py-1 text-left transition-colors duration-150 enabled:hover:bg-surface-2"
              >
                <code className="shrink-0 font-mono text-[12px] text-fg">{i.path}</code>
                <span className="min-w-0 text-[12px] leading-snug text-muted">{i.description}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FiltersTab() {
  return (
    <div className="flex flex-col gap-3">
      {TEMPLATE_FILTERS.map((f) => (
        <div key={f.name} className="text-[12.5px] leading-snug">
          <div className="flex items-baseline gap-2">
            <code className="shrink-0 font-mono font-medium text-fg">{f.name}</code>
            <span className="text-muted">{f.description}</span>
          </div>
          <code className="mt-1 block font-mono text-[11.5px] text-muted">{f.example}</code>
        </div>
      ))}
    </div>
  );
}

function ShortcutsTab() {
  return (
    <div className="flex flex-col">
      {SHORTCUTS.map(([label, keys]) => (
        <div key={label} className="flex h-8 items-center justify-between gap-3 text-[13px]">
          <span className="text-fg">{label}</span>
          <Shortcut className="text-[12px]">{keys}</Shortcut>
        </div>
      ))}
    </div>
  );
}
