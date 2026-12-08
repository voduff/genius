import type { ReactFlowInstance } from '@xyflow/react';
import { getBlock } from '@genius/shared';
import { isBlockNode, nodeSize, NODE_WIDTH, type EditorEdge, type EditorNode } from './graph';
import type { EditorStore } from './store';

export type RF = ReactFlowInstance<EditorNode, EditorEdge>;
export const CANVAS_ID = 'genius-flow-canvas';
/** dataTransfer type used when dragging a block from the palette onto the canvas. */
export const DRAG_MIME = 'application/x-genius-block';

interface XY {
  x: number;
  y: number;
}

export function canvasRect(): DOMRect | null {
  return document.getElementById(CANVAS_ID)?.getBoundingClientRect() ?? null;
}

/* ───────── floating panels ─────────
 * The palette and inspector float over the canvas. "Centre", "visible" and "fit" all mean
 * *within the part of the canvas they don't cover*.
 */
export const PANEL_MARGIN = 12;
export const PALETTE_WIDTH = 264;
export const INSPECTOR_WIDTH = 360;
const TOOLBAR_CLEARANCE = 72;

let paletteOpen = true;
/** Called by the editor shell whenever the palette is shown/hidden. */
export function setPaletteOpen(open: boolean) {
  paletteOpen = open;
}

/** Pixels of the canvas covered on each side. The inspector is open exactly when something is selected. */
export function canvasInsets(inspectorOpen: boolean): { left: number; right: number; top: number; bottom: number } {
  const narrow = typeof window !== 'undefined' && window.innerWidth < 900;
  return {
    left: paletteOpen && !narrow ? PALETTE_WIDTH + PANEL_MARGIN * 2 : 0,
    right: inspectorOpen && !narrow ? INSPECTOR_WIDTH + PANEL_MARGIN * 2 : 0,
    top: 0,
    bottom: TOOLBAR_CLEARANCE,
  };
}

/** fitView padding that keeps the graph clear of the floating panels and the toolbar. */
export function fitPadding(inspectorOpen: boolean) {
  const i = canvasInsets(inspectorOpen);
  return { top: '56px', bottom: `${i.bottom + 24}px`, left: `${i.left + 56}px`, right: `${i.right + 56}px` } as const;
}

export function canvasCenter(rf: RF, store?: EditorStore): XY {
  const r = canvasRect();
  if (!r) return { x: 0, y: 0 };
  const i = canvasInsets(!!store && store.selectedIds().length > 0);
  return rf.screenToFlowPosition({ x: r.left + i.left + (r.width - i.left - i.right) / 2, y: r.top + (r.height - i.bottom) / 2 });
}

export function focusNode(rf: RF, store: EditorStore, id: string, select = true) {
  if (select) store.select([id]);
  const n = rf.getNode(id);
  if (!n) return;
  const { width, height } = nodeSize(n);
  const zoom = Math.max(rf.getZoom(), 0.9);
  const i = canvasInsets(store.selectedIds().length > 0);
  // setCenter centres in the whole canvas; shift so the node lands in the middle of the uncovered part
  rf.setCenter(n.position.x + width / 2 + (i.right - i.left) / 2 / zoom, n.position.y + height / 2 + i.bottom / 2 / zoom, { zoom, duration: motion(350) });
}

export function ensureVisible(rf: RF, store: EditorStore, id: string) {
  const n = rf.getNode(id);
  const r = canvasRect();
  if (!n || !r) return;
  const size = nodeSize(n);
  const i = canvasInsets(store.selectedIds().length > 0);
  const tl = rf.flowToScreenPosition(n.position);
  const br = rf.flowToScreenPosition({ x: n.position.x + size.width, y: n.position.y + size.height });
  if (tl.x < r.left + i.left + 24 || tl.y < r.top + 24 || br.x > r.right - i.right - 24 || br.y > r.bottom - i.bottom - 16) focusNode(rf, store, id, false);
}

/** Where a block added from `nodeId`'s output should go: one column to the right, level with that output. */
export function positionAfter(rf: RF, store: EditorStore, nodeId: string, handleId: string): XY | null {
  const src = store.getNode(nodeId);
  if (!isBlockNode(src)) return null;
  const size = nodeSize(src);
  const handle = rf.getInternalNode(nodeId)?.internals.handleBounds?.source?.find((h) => h.id === handleId);
  const handleY = handle ? handle.y + handle.height / 2 : HEADER_CENTER;
  return store.findFreeSpot({ x: Math.round(src.position.x + size.width + 96), y: Math.round(src.position.y + handleY - HEADER_CENTER) });
}

/** Vertical centre of a block node's header (where its input handle sits). */
export const HEADER_CENTER = 22;

/** Viewport animation duration, 0 when the user prefers reduced motion. */
export function motion(ms: number): number {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : ms;
}

/** Add (or replace) the flow trigger: left of the existing graph, auto-connected to a lone root. */
export function addTrigger(rf: RF, store: EditorStore, type: string): string | null {
  if (store.hasTrigger()) return store.replaceTrigger(type);
  const { nodes, edges } = store.getState();
  const blocks = nodes.filter(isBlockNode);
  if (!blocks.length) {
    const c = canvasCenter(rf, store);
    return store.addBlock(type, { x: Math.round(c.x - NODE_WIDTH / 2), y: Math.round(c.y - 60) });
  }
  const roots = blocks.filter((b) => !edges.some((e) => e.target === b.id));
  const leftmost = [...blocks].sort((a, b) => a.position.x - b.position.x)[0];
  const anchor = roots.length === 1 ? roots[0] : leftmost;
  const id = store.addBlock(type, { x: leftmost.position.x - NODE_WIDTH - 96, y: anchor.position.y }, { to: roots.length === 1 ? roots[0].id : undefined });
  if (id) requestAnimationFrame(() => ensureVisible(rf, store, id));
  return id;
}

/** Palette click: connect after the selected node when possible, otherwise drop near the viewport centre. */
export function addBlockSmart(rf: RF, store: EditorStore, type: string): string | null {
  const def = getBlock(type);
  if (!def) return null;
  if (def.kind === 'trigger') return addTrigger(rf, store, type);
  const { nodes, edges } = store.getState();
  const sel = nodes.filter((n) => n.selected);
  if (sel.length === 1 && isBlockNode(sel[0])) {
    const src = sel[0];
    const sdef = getBlock(src.data.blockType);
    if (sdef?.outputs.length) {
      const handle = sdef.outputs.find((o) => o.tone !== 'error' && !edges.some((e) => e.source === src.id && e.sourceHandle === o.id)) ?? sdef.outputs[0];
      const hIdx = sdef.outputs.indexOf(handle);
      const size = nodeSize(src);
      const pos = store.findFreeSpot({ x: src.position.x + size.width + 96, y: src.position.y + hIdx * 110 });
      const id = store.addBlock(type, pos, { from: { nodeId: src.id, handleId: handle.id } });
      if (id) requestAnimationFrame(() => ensureVisible(rf, store, id));
      return id;
    }
  }
  const c = canvasCenter(rf, store);
  const pos = store.findFreeSpot({ x: Math.round(c.x - NODE_WIDTH / 2), y: Math.round(c.y - 40) });
  return store.addBlock(type, pos);
}
