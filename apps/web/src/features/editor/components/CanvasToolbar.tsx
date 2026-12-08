import { useReactFlow, useStore } from '@xyflow/react';
import { LayoutGrid, Map as MapIcon, Maximize, Minus, Plus, StickyNote } from 'lucide-react';
import { cn } from '@/lib/cn';
import { motion } from '../lib/actions';
import { MOD } from '../lib/hooks';
import { HelpPopover } from './HelpPopover';
import { Divider, IconButton, panelCls, Shortcut, Tip } from './ui';

/**
 * The one piece of canvas chrome: add · note / tidy · zoom / fit · minimap / help.
 * Sits bottom-centre, floating over the canvas.
 */
export function CanvasToolbar({
  onAdd,
  onNote,
  onTidy,
  onFit,
  canTidy,
  minimap,
  onToggleMinimap,
}: {
  onAdd: () => void;
  onNote: () => void;
  onTidy: () => void;
  onFit: () => void;
  canTidy: boolean;
  minimap: boolean;
  onToggleMinimap: () => void;
}) {
  return (
    <div role="toolbar" aria-label="Canvas tools" className={cn(panelCls, 'pointer-events-auto flex items-center gap-0.5 p-1')}>
      <Tip label="Add block" shortcut={`${MOD}K`}>
        <button
          type="button"
          onClick={onAdd}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-accent pr-3 pl-2 text-[13px] font-medium whitespace-nowrap text-accent-fg transition-opacity duration-150 hover:opacity-90"
        >
          <Plus className="size-4" />
          Add block
          <Shortcut className="ml-1 text-accent-fg/60">{MOD}K</Shortcut>
        </button>
      </Tip>
      <Divider />
      <IconButton label="Add note" shortcut="⇧N" onClick={onNote}>
        <StickyNote />
      </IconButton>
      <IconButton label="Tidy up" onClick={onTidy} disabled={!canTidy}>
        <LayoutGrid />
      </IconButton>
      <Divider />
      <ZoomControls />
      <IconButton label="Fit view" shortcut="⇧1" onClick={onFit}>
        <Maximize />
      </IconButton>
      <Divider />
      <IconButton label={minimap ? 'Hide minimap' : 'Show minimap'} active={minimap} aria-pressed={minimap} onClick={onToggleMinimap}>
        <MapIcon />
      </IconButton>
      <HelpPopover />
    </div>
  );
}

function ZoomControls() {
  const rf = useReactFlow();
  const zoom = useStore((s) => Math.round(s.transform[2] * 100));
  const atMin = useStore((s) => s.transform[2] <= s.minZoom + 0.001);
  const atMax = useStore((s) => s.transform[2] >= s.maxZoom - 0.001);
  return (
    <>
      <IconButton label="Zoom out" shortcut="−" disabled={atMin} onClick={() => void rf.zoomOut({ duration: motion(160) })}>
        <Minus />
      </IconButton>
      <Tip label="Reset zoom to 100%" shortcut="⇧0">
        <button
          type="button"
          onClick={() => void rf.zoomTo(1, { duration: motion(200) })}
          aria-label={`Zoom ${zoom}%, reset to 100%`}
          className="h-8 w-12 rounded-lg text-center text-[12.5px] font-medium text-muted tabular-nums transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
        >
          {zoom}%
        </button>
      </Tip>
      <IconButton label="Zoom in" shortcut="+" disabled={atMax} onClick={() => void rf.zoomIn({ duration: motion(160) })}>
        <Plus />
      </IconButton>
    </>
  );
}
