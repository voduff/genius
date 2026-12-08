import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useReactFlow } from '@xyflow/react';
import { AlertCircle, AlertTriangle, ArrowLeft, Check, ChevronDown, Loader2, PanelLeft, Redo2, RotateCw, Undo2 } from 'lucide-react';
import { getBlock, type DiscordGuildLite } from '@genius/shared';
import { Badge, Switch } from '@/components/ui';
import { cn } from '@/lib/cn';
import { focusNode, type RF } from '../lib/actions';
import { isBlockNode, nodeTitle, type EditorEdge, type EditorNode } from '../lib/graph';
import { MOD } from '../lib/hooks';
import { useEditor, useEditorStore } from '../lib/store';
import { BlockIcon } from './BlockIcon';
import { FlowSettings } from './FlowSettings';
import { Popover, PopoverContent, PopoverTrigger } from './Popover';
import { Divider, IconButton, Tip } from './ui';

export type SaveStatus = 'saved' | 'saving' | 'dirty' | 'error';

export function TopBar({
  botId,
  botName,
  status,
  saveError,
  onSave,
  paletteOpen,
  onTogglePalette,
  guilds,
  guildId,
  onGuildChange,
  demo,
}: {
  botId: string;
  botName?: string;
  status: SaveStatus;
  saveError?: string | null;
  onSave: () => void;
  paletteOpen: boolean;
  onTogglePalette: () => void;
  guilds: DiscordGuildLite[];
  guildId: string | null;
  onGuildChange: (id: string) => void;
  demo?: boolean;
}) {
  const store = useEditorStore();
  const name = useEditor((s) => s.meta.name);
  const enabled = useEditor((s) => s.meta.enabled);
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const backTo = `/app/bots/${botId}/flows`;

  return (
    <header className="relative z-30 flex h-12 shrink-0 items-center gap-1 border-b border-border bg-surface px-2">
      <Tip label="Back to flows" side="bottom">
        <Link to={backTo} aria-label="Back to flows" className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg">
          <ArrowLeft className="size-4" />
        </Link>
      </Tip>
      <IconButton label={paletteOpen ? 'Hide blocks' : 'Show blocks'} side="bottom" active={paletteOpen} aria-pressed={paletteOpen} onClick={onTogglePalette}>
        <PanelLeft />
      </IconButton>

      {/* breadcrumb: Bot / Flow ▾ */}
      <nav aria-label="Breadcrumb" className="ml-2 flex min-w-0 items-center gap-1 text-[13px]">
        {botName && (
          <>
            <Link to={backTo} title={botName} className="hidden max-w-40 truncate rounded-md px-1.5 py-1 text-muted transition-colors duration-150 hover:text-fg sm:block">
              {botName}
            </Link>
            <span aria-hidden className="hidden text-subtle sm:block">
              /
            </span>
          </>
        )}
        <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              title={name || 'Untitled flow'}
              aria-label="Flow settings"
              className="flex h-8 min-w-0 items-center gap-1.5 rounded-lg px-2 font-medium text-fg transition-colors duration-150 hover:bg-surface-2 data-[state=open]:bg-surface-2"
            >
              <span className="max-w-[40vw] truncate sm:max-w-72">{name || 'Untitled flow'}</span>
              <ChevronDown className="size-3.5 shrink-0 text-muted" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[340px] p-0">
            <FlowSettings guilds={guilds} guildId={guildId} onGuildChange={onGuildChange} onClose={() => setSettingsOpen(false)} />
          </PopoverContent>
        </Popover>
        {demo && (
          <Badge tone="neutral" className="ml-1">
            Demo
          </Badge>
        )}
      </nav>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        <IssuesPill />

        <IconButton label="Undo" shortcut={`${MOD}Z`} side="bottom" disabled={!canUndo} onClick={store.undo}>
          <Undo2 />
        </IconButton>
        <IconButton label="Redo" shortcut={`${MOD}⇧Z`} side="bottom" disabled={!canRedo} onClick={store.redo}>
          <Redo2 />
        </IconButton>

        <SaveStatusButton status={status} error={saveError} onSave={onSave} />

        <Divider className="mx-1.5" />

        <Tip label={enabled ? 'This flow runs when triggered' : "Disabled flows don't run"} side="bottom">
          <label className="flex h-8 cursor-pointer items-center gap-2 rounded-lg pr-1.5 pl-1 text-[13px] text-muted transition-colors duration-150 hover:text-fg">
            <Switch checked={enabled} onCheckedChange={(c) => store.setMeta({ enabled: c })} aria-label="Flow enabled" />
            <span className={cn('hidden sm:inline', enabled && 'text-fg')}>Enabled</span>
          </label>
        </Tip>
      </div>
    </header>
  );
}

/** Quiet save state. Click = save now (or retry). */
function SaveStatusButton({ status, error, onSave }: { status: SaveStatus; error?: string | null; onSave: () => void }) {
  if (status === 'error')
    return (
      <Tip label={error || 'Could not save'} side="bottom">
        <button type="button" onClick={onSave} className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium text-danger transition-colors duration-150 hover:bg-danger/10">
          <AlertCircle className="size-3.5" />
          Not saved
          <span className="flex items-center gap-1 text-fg">
            <RotateCw className="size-3" /> Retry
          </span>
        </button>
      </Tip>
    );
  const tip = status === 'dirty' ? 'Save now' : status === 'saved' ? 'All changes saved' : 'Saving your changes';
  return (
    <Tip label={tip} shortcut={status === 'dirty' ? `${MOD}S` : undefined} side="bottom">
      <button
        type="button"
        onClick={onSave}
        aria-live="polite"
        className="flex h-8 min-w-[76px] items-center gap-1.5 rounded-lg px-2 text-[12.5px] text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
      >
        {status === 'saving' && (
          <>
            <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" /> Saving…
          </>
        )}
        {status === 'saved' && (
          <>
            <Check className="size-3.5" /> Saved
          </>
        )}
        {status === 'dirty' && (
          <>
            <span className="mx-1 size-1.5 rounded-full bg-warning" /> Unsaved
          </>
        )}
      </button>
    </Tip>
  );
}

/** Only rendered when there is something to fix. */
function IssuesPill() {
  const issues = useEditor((s) => s.issues);
  const [open, setOpen] = useState(false);
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - errors;
  if (!issues.length) return null;
  const summary = [errors && `${errors} error${errors === 1 ? '' : 's'}`, warnings && `${warnings} warning${warnings === 1 ? '' : 's'}`].filter(Boolean).join(', ');

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tip label={summary} side="bottom">
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Problems: ${summary}`}
            className={cn(
              'mr-1 flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium tabular-nums transition-colors duration-150',
              errors ? 'bg-danger/10 text-danger hover:bg-danger/15' : 'bg-warning/10 text-warning hover:bg-warning/15',
            )}
          >
            {errors ? <AlertCircle className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
            {issues.length} {issues.length === 1 ? 'issue' : 'issues'}
          </button>
        </PopoverTrigger>
      </Tip>
      <PopoverContent align="end" className="flex w-[360px] flex-col p-0">
        <div className="flex h-10 shrink-0 items-center justify-between px-3">
          <span className="text-[13px] font-medium">Problems</span>
          <span className="text-[12px] text-muted">{summary}</span>
        </div>
        <IssuesList onNavigate={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

function IssuesList({ onNavigate }: { onNavigate: () => void }) {
  const store = useEditorStore();
  const rf = useReactFlow<EditorNode, EditorEdge>() as RF;
  const issues = useEditor((s) => s.issues);
  const nodes = store.getState().nodes;
  return (
    <div className="ge-scroll max-h-80 min-h-0 overflow-y-auto px-1 pb-1">
      {issues.map((i, k) => {
        const n = i.nodeId ? nodes.find((x) => x.id === i.nodeId) : undefined;
        const def = isBlockNode(n) ? getBlock(n.data.blockType) : undefined;
        const field = i.field ? def?.fields.find((f) => f.key === i.field!.split(/[.[]/)[0])?.label : undefined;
        return (
          <button
            key={k}
            type="button"
            disabled={!n}
            onClick={() => {
              if (!n) return;
              onNavigate();
              focusNode(rf, store, n.id);
              if (i.field) store.focusField(n.id, i.field);
            }}
            className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left transition-colors duration-150 hover:bg-surface-2 disabled:hover:bg-transparent"
          >
            {i.severity === 'error' ? <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-danger" /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />}
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] leading-snug text-fg">{i.message}</span>
              {n && isBlockNode(n) && (
                <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] text-muted">
                  <BlockIcon name={def?.icon} className="size-3 shrink-0" />
                  <span className="truncate">{nodeTitle(n)}</span>
                  {field && <span className="shrink-0">· {field}</span>}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
