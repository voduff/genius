import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  MiniMap,
  Panel,
  ReactFlow,
  SelectionMode,
  useNodesInitialized,
  useReactFlow,
  type FinalConnectionState,
  type NodeTypes,
  type EdgeTypes,
  type Viewport,
} from '@xyflow/react';
import { ClipboardPaste, Copy, CopyPlus, Eye, EyeOff, LayoutGrid, Maximize, MousePointer2, Pencil, Repeat, Scissors, StickyNote, Trash2, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { getBlock } from '@genius/shared';
import { cn } from '@/lib/cn';
import { addBlockSmart, addTrigger, canvasCenter, canvasInsets, canvasRect, CANVAS_ID, DRAG_MIME, ensureVisible, fitPadding, HEADER_CENTER, INSPECTOR_WIDTH, motion, PANEL_MARGIN, positionAfter, type RF } from '../lib/actions';
import { EDGE_TYPE, findTrigger, isBlockNode, nodeSize, NODE_WIDTH, type EditorEdge, type EditorNode } from '../lib/graph';
import { isTypingTarget, MOD, useLocalStorage } from '../lib/hooks';
import { useEditor, useEditorStore } from '../lib/store';
import { BlockNode } from './BlockNode';
import { CanvasToolbar } from './CanvasToolbar';
import { ContextMenu, type MenuEntry } from './ContextMenu';
import { EdgeMarkers, FlowEdge } from './FlowEdge';
import { NoteNode, requestNoteEdit } from './NoteNode';
import { QuickAdd, type QuickAction } from './QuickAdd';
import { TriggerPicker } from './TriggerPicker';

export const nodeTypes: NodeTypes = { block: BlockNode, note: NoteNode } as unknown as NodeTypes;
export const edgeTypes: EdgeTypes = { [EDGE_TYPE]: FlowEdge };

interface XY {
  x: number;
  y: number;
}

type QuickState = {
  screen: XY;
  /** Flow position under the pointer (blocks added from the pane menu / a dropped connection land here). */
  flow: XY;
  from?: { nodeId: string; handleId: string };
  to?: string;
  /** Opened from an output's "+": place the block one column to the right of `from`. */
  after?: boolean;
  /** Opened from ⌘K / the toolbar: place like a palette click. */
  smart?: boolean;
  actions?: boolean;
};

const QUICK_W = 340;
const INITIAL_MIN_ZOOM = 0.6;

export function Canvas({ initialViewport }: { initialViewport?: Viewport }) {
  const store = useEditorStore();
  const rf = useReactFlow<EditorNode, EditorEdge>() as RF;
  const nodes = useEditor((s) => s.nodes);
  const edges = useEditor((s) => s.edges);
  const hasTrigger = useEditor((s) => !!findTrigger(s.nodes));
  const hasBlocks = useEditor((s) => s.nodes.some(isBlockNode));
  const inspectorOpen = useEditor((s) => s.nodes.some((n) => n.selected));
  const [quick, setQuick] = useState<QuickState | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [showMinimap, setShowMinimap] = useLocalStorage('genius.editor.showMinimap', false);
  const pointer = useRef<{ flow: XY; inside: boolean }>({ flow: { x: 0, y: 0 }, inside: false });

  const closeQuick = useCallback(() => setQuick(null), []);
  const closeMenu = useCallback(() => setMenu(null), []);

  /* ───────── view ───────── */

  const fit = useCallback(() => void rf.fitView({ duration: motion(300), padding: fitPadding(store.selectedIds().length > 0), maxZoom: 1 }), [rf, store]);

  // First open of a flow without a saved viewport: frame the graph in the uncovered part of the canvas,
  // never blown up past 100% and never shrunk below 60% (big graphs start at their trigger instead).
  const initialized = useNodesInitialized();
  const [framed, setFramed] = useState(() => !!initialViewport || !store.getState().nodes.length);
  const didFrame = useRef(!!initialViewport || !store.getState().nodes.length);
  useLayoutEffect(() => {
    // `didFrame` (not `framed`) guards this: if measuring is slow the fallback below reveals the canvas
    // first, and we still want to frame the graph once sizes are known.
    if (didFrame.current || !initialized) return;
    didFrame.current = true;
    const r = canvasRect();
    const all = rf.getNodes();
    if (r && all.length) {
      const b = rf.getNodesBounds(all);
      const i = canvasInsets(false);
      const pad = { l: i.left + 56, r: i.right + 56, t: 56, b: i.bottom + 24 };
      const free = { w: Math.max(200, r.width - pad.l - pad.r), h: Math.max(200, r.height - pad.t - pad.b) };
      const zoom = Math.max(INITIAL_MIN_ZOOM, Math.min(1, free.w / Math.max(1, b.width), free.h / Math.max(1, b.height)));
      const anchor = findTrigger(store.getState().nodes) ?? [...all].sort((a, c) => a.position.x - c.position.x)[0];
      const fitsX = b.width * zoom <= free.w;
      const fitsY = b.height * zoom <= free.h;
      const x = fitsX ? pad.l + (free.w - b.width * zoom) / 2 - b.x * zoom : pad.l - anchor.position.x * zoom;
      const y = fitsY ? pad.t + (free.h - b.height * zoom) / 2 - b.y * zoom : pad.t + free.h / 2 - (anchor.position.y + nodeSize(anchor).height / 2) * zoom;
      void rf.setViewport({ x: Math.round(x), y: Math.round(y), zoom });
    }
    setFramed(true);
  }, [framed, initialized, rf, store]);
  // never leave the canvas hidden if measuring stalls for some reason
  useEffect(() => {
    if (framed) return;
    const t = setTimeout(() => setFramed(true), 800);
    return () => clearTimeout(t);
  }, [framed]);

  // Clicking a block opens the inspector over the right edge of the canvas: nudge the view so the block isn't under it.
  const revealBesideInspector = useCallback(
    (id: string) => {
      requestAnimationFrame(() => {
        const n = rf.getNode(id);
        const r = canvasRect();
        if (!n || !r || !store.selectedIds().length) return;
        const i = canvasInsets(true);
        if (!i.right) return;
        const right = rf.flowToScreenPosition({ x: n.position.x + nodeSize(n).width, y: n.position.y }).x;
        const over = right - (r.right - i.right - 24);
        if (over <= 0) return;
        const vp = rf.getViewport();
        void rf.setViewport({ ...vp, x: vp.x - over }, { duration: motion(220) });
      });
    },
    [rf, store],
  );

  /* ───────── adding ───────── */

  const pickQuick = useCallback(
    (type: string) => {
      if (!quick) return;
      const def = getBlock(type);
      if (!def) return;
      if (def.kind === 'trigger') {
        addTrigger(rf, store, type);
        return;
      }
      if (quick.smart) {
        addBlockSmart(rf, store, type);
        return;
      }
      if (quick.after && quick.from) {
        const pos = positionAfter(rf, store, quick.from.nodeId, quick.from.handleId);
        if (pos) {
          const id = store.addBlock(type, pos, { from: quick.from });
          if (id) requestAnimationFrame(() => ensureVisible(rf, store, id));
          return;
        }
      }
      const pos = quick.to
        ? { x: quick.flow.x - NODE_WIDTH - 8, y: quick.flow.y - HEADER_CENTER }
        : quick.from
          ? { x: quick.flow.x + 8, y: quick.flow.y - HEADER_CENTER }
          : { x: quick.flow.x - 20, y: quick.flow.y - HEADER_CENTER };
      store.addBlock(type, { x: Math.round(pos.x), y: Math.round(pos.y) }, { from: quick.from, to: quick.to });
    },
    [quick, rf, store],
  );

  const openQuickAt = useCallback(
    (clientX: number, clientY: number, extra: Partial<QuickState> = {}) => {
      setMenu(null);
      setQuick({ screen: { x: clientX, y: clientY }, flow: rf.screenToFlowPosition({ x: clientX, y: clientY }), ...extra });
    },
    [rf],
  );

  /** ⌘K / toolbar: command-palette style, centred near the top of the uncovered canvas. */
  const openQuickCentered = useCallback(() => {
    const r = canvasRect();
    if (!r) return;
    const i = canvasInsets(store.selectedIds().length > 0);
    openQuickAt(r.left + i.left + (r.width - i.left - i.right - QUICK_W) / 2, r.top + Math.min(120, r.height * 0.16), { actions: true, smart: true });
  }, [openQuickAt, store]);

  const addNoteAt = useCallback(
    (p: XY) => {
      const id = store.addNote({ x: Math.round(p.x), y: Math.round(p.y) });
      requestNoteEdit(id);
    },
    [store],
  );

  const tidy = useCallback(() => {
    store.tidy();
    requestAnimationFrame(() => requestAnimationFrame(() => void rf.fitView({ duration: motion(400), padding: fitPadding(store.selectedIds().length > 0), maxZoom: 1 })));
  }, [rf, store]);

  const paste = useCallback(
    (at?: XY) => {
      const r = store.paste(at);
      if (r.skippedTrigger) toast.message('Trigger not pasted', { description: 'A flow can only have one trigger.' });
      return r.count;
    },
    [store],
  );

  // requests from other surfaces: inspector / flow settings ("replace trigger"), nodes ("+" on an open output)
  useEffect(
    () =>
      store.onUI((e) => {
        if (e.type === 'pick-trigger') {
          setQuick(null);
          setMenu(null);
          setPickerOpen(true);
        } else if (e.type === 'quick-add') {
          openQuickAt(e.anchor.x + 12, e.anchor.y - 20, { from: { nodeId: e.nodeId, handleId: e.handleId }, after: true });
        }
      }),
    [openQuickAt, store],
  );

  /* ───────── connections ───────── */

  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      setConnecting(false);
      if (state.isValid || !state.fromNode || !state.fromHandle || state.toNode) return;
      const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
      // Dropped on a node body (not exactly on its handle): connect to it directly.
      const overId = document.elementFromPoint(pt.clientX, pt.clientY)?.closest('.react-flow__node')?.getAttribute('data-id');
      if (overId && overId !== state.fromNode.id) {
        if (state.fromHandle.type === 'source') {
          store.connect({ source: state.fromNode.id, sourceHandle: state.fromHandle.id ?? 'next', target: overId, targetHandle: 'in' });
        } else {
          const over = store.getNode(overId);
          const out = isBlockNode(over) ? getBlock(over.data.blockType)?.outputs[0] : undefined;
          if (out) store.connect({ source: overId, sourceHandle: out.id, target: state.fromNode.id, targetHandle: 'in' });
        }
        return;
      }
      if (state.fromHandle.type === 'source') openQuickAt(pt.clientX, pt.clientY, { from: { nodeId: state.fromNode.id, handleId: state.fromHandle.id ?? 'next' } });
      else openQuickAt(pt.clientX, pt.clientY, { to: state.fromNode.id });
    },
    [openQuickAt, store],
  );

  /* ───────── DnD from palette ───────── */

  const onDragOver = useCallback((e: DragEvent) => {
    if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDrop = useCallback(
    (e: DragEvent) => {
      const type = e.dataTransfer.getData(DRAG_MIME);
      if (!type) return;
      e.preventDefault();
      const def = getBlock(type);
      if (!def) return;
      if (def.kind === 'trigger') {
        addTrigger(rf, store, type);
        return;
      }
      const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
      store.addBlock(type, { x: Math.round(p.x - NODE_WIDTH / 2), y: Math.round(p.y - HEADER_CENTER) });
    },
    [rf, store],
  );

  /* ───────── context menus ───────── */

  const paneActions = useCallback(
    (flow: XY, centered?: boolean): QuickAction[] => [
      { id: 'note', label: 'Add note', icon: <StickyNote />, shortcut: '⇧N', onSelect: () => addNoteAt(centered ? canvasCenter(rf, store) : flow) },
      { id: 'paste', label: 'Paste', icon: <ClipboardPaste />, shortcut: `${MOD}V`, onSelect: () => paste(centered ? undefined : flow) },
      { id: 'tidy', label: 'Tidy up', icon: <LayoutGrid />, onSelect: tidy },
      { id: 'all', label: 'Select all', icon: <MousePointer2 />, shortcut: `${MOD}A`, onSelect: () => store.selectAll() },
      { id: 'fit', label: 'Fit view', icon: <Maximize />, shortcut: '⇧1', onSelect: fit },
    ],
    [addNoteAt, fit, paste, rf, store, tidy],
  );

  const onPaneContextMenu = useCallback(
    (e: ReactMouseEvent | MouseEvent) => {
      e.preventDefault();
      const flow = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
      setMenu(null);
      setQuick({ screen: { x: e.clientX, y: e.clientY }, flow, actions: true });
    },
    [rf],
  );

  const selectionEntries = useCallback(
    (ids: string[]): MenuEntry[] => {
      const blocks = ids.map((id) => store.getNode(id)).filter(isBlockNode);
      const allDisabled = blocks.length > 0 && blocks.every((b) => b.data.disabled);
      return [
        { id: 'h', heading: `${ids.length} selected` },
        { id: 'dup', label: 'Duplicate', icon: <CopyPlus />, shortcut: `${MOD}D`, onSelect: () => store.duplicate(ids) },
        { id: 'copy', label: 'Copy', icon: <Copy />, shortcut: `${MOD}C`, onSelect: () => store.copy(ids) },
        { id: 'cut', label: 'Cut', icon: <Scissors />, shortcut: `${MOD}X`, onSelect: () => store.cut(ids) },
        ...(blocks.length ? [{ id: 'dis', label: allDisabled ? 'Enable' : 'Disable', icon: allDisabled ? <Eye /> : <EyeOff />, onSelect: () => store.setDisabled(ids, !allDisabled) }] : []),
        { id: 's', separator: true },
        { id: 'del', label: 'Delete', icon: <Trash2 />, shortcut: '⌫', danger: true, onSelect: () => store.deleteNodes(ids) },
      ];
    },
    [store],
  );

  const onNodeContextMenu = useCallback(
    (e: ReactMouseEvent, node: EditorNode) => {
      e.preventDefault();
      setQuick(null);
      const selected = store.selectedIds();
      if (selected.length > 1 && selected.includes(node.id)) {
        setMenu({ x: e.clientX, y: e.clientY, entries: selectionEntries(selected) });
        return;
      }
      store.select([node.id]);
      if (!isBlockNode(node)) {
        setMenu({
          x: e.clientX,
          y: e.clientY,
          entries: [
            { id: 'dup', label: 'Duplicate', icon: <CopyPlus />, shortcut: `${MOD}D`, onSelect: () => store.duplicate([node.id]) },
            { id: 's', separator: true },
            { id: 'del', label: 'Delete', icon: <Trash2 />, danger: true, shortcut: '⌫', onSelect: () => store.deleteNodes([node.id]) },
          ],
        });
        return;
      }
      const def = getBlock(node.data.blockType);
      const isTrig = def?.kind === 'trigger';
      setMenu({
        x: e.clientX,
        y: e.clientY,
        entries: [
          { id: 'rename', label: 'Rename', icon: <Pencil />, shortcut: 'F2', onSelect: () => store.requestRename(node.id) },
          ...(isTrig
            ? [{ id: 'replace', label: 'Replace trigger…', icon: <Repeat />, onSelect: () => setPickerOpen(true) }]
            : [
                { id: 'dup', label: 'Duplicate', icon: <CopyPlus />, shortcut: `${MOD}D`, onSelect: () => void store.duplicate([node.id]) },
                { id: 'dis', label: node.data.disabled ? 'Enable' : 'Disable', icon: node.data.disabled ? <Eye /> : <EyeOff />, onSelect: () => store.setDisabled([node.id]) },
              ]),
          { id: 'copy', label: 'Copy', icon: <Copy />, shortcut: `${MOD}C`, onSelect: () => void store.copy([node.id]) },
          { id: 's', separator: true },
          { id: 'del', label: 'Delete', icon: <Trash2 />, shortcut: '⌫', danger: true, onSelect: () => store.deleteNodes([node.id]) },
        ],
      });
    },
    [selectionEntries, store],
  );

  const onSelectionContextMenu = useCallback(
    (e: ReactMouseEvent, sel: EditorNode[]) => {
      e.preventDefault();
      setQuick(null);
      setMenu({ x: e.clientX, y: e.clientY, entries: selectionEntries(sel.map((n) => n.id)) });
    },
    [selectionEntries],
  );

  /* ───────── keyboard ───────── */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (isTypingTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      } else if (mod && k === 'y') {
        e.preventDefault();
        store.redo();
      } else if (mod && k === 'c') {
        if (window.getSelection()?.toString()) return;
        if (store.copy()) e.preventDefault();
      } else if (mod && k === 'x') {
        if (store.cut()) e.preventDefault();
      } else if (mod && k === 'v') {
        e.preventDefault();
        const p = pointer.current;
        paste(p.inside ? p.flow : undefined);
      } else if (mod && k === 'd') {
        e.preventDefault();
        const r = store.duplicate();
        if (r.skippedTrigger) toast.message('Trigger not duplicated', { description: 'A flow can only have one trigger.' });
      } else if (mod && k === 'a') {
        e.preventDefault();
        store.selectAll();
      } else if (mod && k === 'k') {
        e.preventDefault();
        openQuickCentered();
      } else if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        store.deleteSelection();
      } else if (!mod && e.key === 'F2') {
        const ids = store.selectedIds();
        if (ids.length === 1) {
          e.preventDefault();
          store.requestRename(ids[0]);
        }
      } else if (e.shiftKey && !mod && (e.key === '!' || e.code === 'Digit1')) {
        e.preventDefault();
        fit();
      } else if (e.shiftKey && !mod && (e.key === ')' || e.code === 'Digit0')) {
        e.preventDefault();
        void rf.zoomTo(1, { duration: motion(200) });
      } else if (!mod && !e.altKey && (e.key === '+' || e.key === '=')) {
        e.preventDefault();
        void rf.zoomIn({ duration: motion(160) });
      } else if (!mod && !e.altKey && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        void rf.zoomOut({ duration: motion(160) });
      } else if (e.key === 'Escape') {
        if (document.querySelector('[data-radix-popper-content-wrapper] [role="menu"]')) return;
        store.clearSelection();
      } else if (!mod && !e.altKey && k === 'n' && e.shiftKey) {
        e.preventDefault();
        addNoteAt(pointer.current.inside ? pointer.current.flow : canvasCenter(rf, store));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [addNoteAt, fit, openQuickCentered, paste, rf, store]);

  const onMouseMove = useCallback(
    (e: ReactMouseEvent) => {
      pointer.current = { flow: rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }), inside: true };
    },
    [rf],
  );

  const minimapColor = useCallback((n: EditorNode) => {
    if (!isBlockNode(n)) return 'var(--surface-3)';
    return getBlock(n.data.blockType)?.kind === 'trigger' ? 'var(--accent)' : 'var(--border-strong)';
  }, []);

  const proOptions = useMemo(() => ({ hideAttribution: false }), []);
  const defaultEdgeOptions = useMemo(() => ({ type: EDGE_TYPE }), []);

  return (
    <div id={CANVAS_ID} className="relative h-full w-full" onDragOver={onDragOver} onDrop={onDrop} onMouseMove={onMouseMove} onMouseLeave={() => (pointer.current.inside = false)}>
      <EdgeMarkers />
      <ReactFlow<EditorNode, EditorEdge>
        className={cn('genius-flow transition-opacity duration-200', connecting && 'ge-connecting', !framed && 'opacity-0')}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        onNodesChange={store.onNodesChange}
        onEdgesChange={store.onEdgesChange}
        onConnect={store.connect}
        onConnectStart={() => setConnecting(true)}
        onConnectEnd={onConnectEnd}
        isValidConnection={store.isValidConnection}
        onNodeDragStart={() => store.checkpoint()}
        onSelectionDragStart={() => store.checkpoint()}
        onPaneContextMenu={onPaneContextMenu}
        onNodeContextMenu={onNodeContextMenu}
        onSelectionContextMenu={onSelectionContextMenu}
        onPaneClick={() => {
          setQuick(null);
          setMenu(null);
        }}
        onNodeClick={(_, n) => revealBesideInspector(n.id)}
        onNodeDoubleClick={(_, n) => {
          if (isBlockNode(n)) store.requestRename(n.id);
        }}
        connectionLineType={ConnectionLineType.Bezier}
        connectionRadius={28}
        deleteKeyCode={null}
        selectionKeyCode="Shift"
        multiSelectionKeyCode={['Meta', 'Control', 'Shift']}
        selectionMode={SelectionMode.Partial}
        snapToGrid
        snapGrid={[8, 8]}
        minZoom={0.15}
        maxZoom={2}
        defaultViewport={initialViewport}
        proOptions={proOptions}
        elevateNodesOnSelect
        zoomOnDoubleClick={false}
        nodeDragThreshold={2}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
        {showMinimap && (
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            nodeColor={minimapColor}
            nodeBorderRadius={8}
            ariaLabel="Minimap"
            style={{ width: 176, height: 116, right: inspectorOpen ? INSPECTOR_WIDTH + PANEL_MARGIN : 0 }}
          />
        )}

        <Panel position="bottom-center" className="!m-3">
          <CanvasToolbar
            onAdd={openQuickCentered}
            onNote={() => addNoteAt(canvasCenter(rf, store))}
            onTidy={tidy}
            onFit={fit}
            canTidy={hasBlocks}
            minimap={showMinimap}
            onToggleMinimap={() => setShowMinimap((s) => !s)}
          />
        </Panel>

        {hasBlocks && !hasTrigger && !pickerOpen && (
          <Panel position="top-center" className="!m-3">
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="ge-fade ge-panel flex h-8 items-center gap-2 rounded-full border border-warning/30 bg-[color-mix(in_srgb,var(--warning)_12%,var(--surface))] px-3 text-[12.5px] text-warning transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--warning)_18%,var(--surface))]"
            >
              <Zap className="size-3.5" />
              This flow has no trigger, so it will never run.
              <span className="font-medium text-fg">Choose a trigger</span>
            </button>
          </Panel>
        )}
      </ReactFlow>

      {(!hasBlocks || pickerOpen) && (
        <div
          className={cn('absolute inset-0 z-20 flex items-center justify-center', pickerOpen ? 'ge-fade bg-bg/60' : 'pointer-events-none')}
          onMouseDown={(e) => pickerOpen && e.target === e.currentTarget && setPickerOpen(false)}
        >
          <TriggerPicker
            hasNodes={hasBlocks}
            replacing={pickerOpen && hasTrigger}
            onClose={pickerOpen ? () => setPickerOpen(false) : undefined}
            onPick={(t) => {
              addTrigger(rf, store, t);
              setPickerOpen(false);
            }}
          />
        </div>
      )}

      {quick && (
        <QuickAdd
          x={quick.screen.x}
          y={quick.screen.y}
          onClose={closeQuick}
          onPick={pickQuick}
          allowTriggers={!hasTrigger && !quick.from && !quick.to}
          title={quick.from ? 'Add next block' : quick.to ? 'Add a block before' : undefined}
          actions={quick.actions ? paneActions(quick.flow, quick.smart) : undefined}
        />
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} entries={menu.entries} onClose={closeMenu} />}
    </div>
  );
}
