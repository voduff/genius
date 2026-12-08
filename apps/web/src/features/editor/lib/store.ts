import { createContext, useContext, useRef, useSyncExternalStore } from 'react';
import { applyEdgeChanges, applyNodeChanges, type Connection, type EdgeChange, type NodeChange } from '@xyflow/react';
import { getBlock, validateGraph, type FlowEdge, type FlowGraph, type FlowNode, type FlowNote, type GraphIssue } from '@genius/shared';
import {
  clone,
  defaultsFor,
  findTrigger,
  flowEdgeToRF,
  flowNodeToRF,
  fromFlowGraph,
  isBlockNode,
  isNoteNode,
  isTriggerType,
  makeBlockNode,
  makeEdge,
  noteToRF,
  NOTE_DEFAULT,
  nodeSize,
  rfToFlowEdge,
  rfToFlowNode,
  rfToNote,
  toFlowGraph,
  uid,
  type BlockRFNode,
  type EditorEdge,
  type EditorNode,
  type NoteRFNode,
} from './graph';
import { layeredLayout } from './layout';

export interface EditorMeta {
  name: string;
  description: string;
  enabled: boolean;
}

export interface NodeIssueSummary {
  level: 'error' | 'warning';
  count: number;
  messages: string[];
}

export interface EditorState {
  nodes: EditorNode[];
  edges: EditorEdge[];
  meta: EditorMeta;
  /** Bumped on every persisted change (graph or meta). */
  version: number;
  issues: GraphIssue[];
  issueIndex: Map<string, NodeIssueSummary>;
  canUndo: boolean;
  canRedo: boolean;
  /** Incremented to ask the inspector to focus the rename field. */
  renameTick: number;
  /** Set when an issue is opened from the problems list: the inspector scrolls to / reveals that field. */
  focusedField: { nodeId: string; field: string; tick: number } | null;
}

/** One-shot requests between editor surfaces (inspector / nodes → canvas). */
export type EditorUIEvent = { type: 'pick-trigger' } | { type: 'quick-add'; nodeId: string; handleId: string; anchor: { x: number; y: number } };

interface Snapshot {
  nodes: EditorNode[];
  edges: EditorEdge[];
}

interface XY {
  x: number;
  y: number;
}

/* ───────── clipboard (shared across editor instances & tabs) ───────── */

interface ClipData {
  kind: 'genius/clip';
  nodes: FlowNode[];
  edges: FlowEdge[];
  notes: FlowNote[];
}
const CLIP_KEY = 'genius.editor.clipboard';
let memoryClip: ClipData | null = null;
function writeClip(c: ClipData) {
  memoryClip = c;
  try {
    localStorage.setItem(CLIP_KEY, JSON.stringify(c));
  } catch {
    /* ignore quota */
  }
}
function readClip(): ClipData | null {
  try {
    const raw = localStorage.getItem(CLIP_KEY);
    if (raw) {
      const c = JSON.parse(raw) as ClipData;
      if (c?.kind === 'genius/clip') return c;
    }
  } catch {
    /* ignore */
  }
  return memoryClip;
}

const HISTORY_LIMIT = 150;
const COALESCE_MS = 1200;

function indexIssues(issues: GraphIssue[]): Map<string, NodeIssueSummary> {
  const m = new Map<string, NodeIssueSummary>();
  for (const i of issues) {
    if (!i.nodeId) continue;
    const cur = m.get(i.nodeId);
    if (!cur) m.set(i.nodeId, { level: i.severity, count: 1, messages: [i.message] });
    else {
      cur.count++;
      cur.messages.push(i.message);
      if (i.severity === 'error') cur.level = 'error';
    }
  }
  return m;
}

export class EditorStore {
  private state: EditorState;
  private listeners = new Set<() => void>();
  private past: Snapshot[] = [];
  private future: Snapshot[] = [];
  private lastKey: string | null = null;
  private lastTime = 0;
  private validateTimer: ReturnType<typeof setTimeout> | null = null;
  private pasteCount = 0;
  private uiListeners = new Set<(e: EditorUIEvent) => void>();

  constructor(graph: FlowGraph | null | undefined, meta: EditorMeta) {
    const { nodes, edges } = fromFlowGraph(graph);
    this.state = { nodes, edges, meta, version: 0, issues: [], issueIndex: new Map(), canUndo: false, canRedo: false, renameTick: 0, focusedField: null };
    this.state = { ...this.state, ...this.computeIssues(nodes, edges) };
  }

  getState = (): EditorState => this.state;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  private set(patch: Partial<EditorState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /* ───────── graph helpers ───────── */

  getGraph(viewport?: FlowGraph['viewport']): FlowGraph {
    return toFlowGraph(this.state.nodes, this.state.edges, viewport);
  }

  getNode(id: string): EditorNode | undefined {
    return this.state.nodes.find((n) => n.id === id);
  }

  selectedIds(): string[] {
    return this.state.nodes.filter((n) => n.selected).map((n) => n.id);
  }

  hasTrigger(): boolean {
    return !!findTrigger(this.state.nodes);
  }

  private computeIssues(nodes: EditorNode[], edges: EditorEdge[]) {
    let issues: GraphIssue[] = [];
    try {
      issues = validateGraph(toFlowGraph(nodes, edges)) ?? [];
    } catch (err) {
      console.warn('[editor] validateGraph threw', err);
    }
    return { issues, issueIndex: indexIssues(issues) };
  }

  private scheduleValidate() {
    if (this.validateTimer) clearTimeout(this.validateTimer);
    this.validateTimer = setTimeout(() => {
      this.validateTimer = null;
      this.set(this.computeIssues(this.state.nodes, this.state.edges));
    }, 180);
  }

  /* ───────── history ───────── */

  /** Record the current graph before a mutation. Same `key` within a short window coalesces (typing, nudging). */
  checkpoint(key?: string) {
    const now = Date.now();
    if (key && key === this.lastKey && now - this.lastTime < COALESCE_MS) {
      this.lastTime = now;
      return;
    }
    this.past.push({ nodes: this.state.nodes, edges: this.state.edges });
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
    this.lastKey = key ?? null;
    this.lastTime = now;
    if (!this.state.canUndo || this.state.canRedo) this.set({ canUndo: true, canRedo: false });
  }

  private commit(nodes: EditorNode[], edges: EditorEdge[], historyKey?: string | false) {
    if (historyKey !== false) this.checkpoint(historyKey);
    this.set({ nodes, edges, version: this.state.version + 1 });
    this.scheduleValidate();
  }

  private restore(s: Snapshot) {
    const nodes = s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
    this.set({ nodes, edges: s.edges, version: this.state.version + 1, canUndo: this.past.length > 0, canRedo: this.future.length > 0 });
    this.scheduleValidate();
  }

  undo = () => {
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push({ nodes: this.state.nodes, edges: this.state.edges });
    this.lastKey = null;
    this.restore(prev);
  };

  redo = () => {
    const next = this.future.pop();
    if (!next) return;
    this.past.push({ nodes: this.state.nodes, edges: this.state.edges });
    this.lastKey = null;
    this.restore(next);
  };

  /* ───────── React Flow plumbing ───────── */

  onNodesChange = (changes: NodeChange<EditorNode>[]) => {
    let persist = false;
    let removing = false;
    for (const c of changes) {
      if (c.type === 'position' && c.position) persist = true;
      else if (c.type === 'remove') (persist = true), (removing = true);
      else if (c.type === 'add' || c.type === 'replace') persist = true;
      else if (c.type === 'dimensions' && c.setAttributes) persist = true;
    }
    if (removing) this.checkpoint();
    const nodes = applyNodeChanges(changes, this.state.nodes);
    let edges = this.state.edges;
    if (removing) {
      const ids = new Set(nodes.map((n) => n.id));
      edges = edges.filter((e) => ids.has(e.source) && ids.has(e.target));
    }
    if (persist) {
      this.set({ nodes, edges, version: this.state.version + 1 });
      this.scheduleValidate();
    } else {
      this.set({ nodes });
    }
  };

  onEdgesChange = (changes: EdgeChange<EditorEdge>[]) => {
    const removing = changes.some((c) => c.type === 'remove');
    if (removing) this.checkpoint();
    const edges = applyEdgeChanges(changes, this.state.edges);
    if (removing || changes.some((c) => c.type === 'add' || c.type === 'replace')) {
      this.set({ edges, version: this.state.version + 1 });
      this.scheduleValidate();
    } else this.set({ edges });
  };

  isValidConnection = (c: Connection | EditorEdge): boolean => {
    if (!c.source || !c.target || c.source === c.target) return false;
    const s = this.getNode(c.source);
    const t = this.getNode(c.target);
    if (!isBlockNode(s) || !isBlockNode(t)) return false;
    if (isTriggerType(t.data.blockType)) return false;
    if ((c.targetHandle ?? 'in') !== 'in') return false;
    if (!c.sourceHandle || c.sourceHandle === 'in') return false;
    return !this.state.edges.some((e) => e.source === c.source && e.target === c.target && e.sourceHandle === c.sourceHandle);
  };

  connect = (c: Connection) => {
    if (!this.isValidConnection(c)) return;
    this.commit(this.state.nodes, [...this.state.edges, makeEdge(c.source, c.sourceHandle!, c.target)]);
  };

  /* ───────── selection ───────── */

  select(ids: string[]) {
    const set = new Set(ids);
    const nodes = this.state.nodes.map((n) => (!!n.selected === set.has(n.id) ? n : { ...n, selected: set.has(n.id) }));
    const edges = this.state.edges.map((e) => (e.selected ? { ...e, selected: false } : e));
    this.set({ nodes, edges });
  }

  selectAll = () => this.select(this.state.nodes.map((n) => n.id));
  clearSelection = () => this.select([]);

  requestRename(id: string) {
    this.select([id]);
    this.set({ renameTick: this.state.renameTick + 1 });
  }

  /** Select a node and ask the inspector to reveal one of its fields (used by the problems list). */
  focusField(nodeId: string, field: string) {
    this.set({ focusedField: { nodeId, field: field.split(/[.[]/)[0], tick: (this.state.focusedField?.tick ?? 0) + 1 } });
  }

  clearFocusedField() {
    if (this.state.focusedField) this.set({ focusedField: null });
  }

  /* ───────── UI events ───────── */

  onUI = (l: (e: EditorUIEvent) => void) => {
    this.uiListeners.add(l);
    return () => {
      this.uiListeners.delete(l);
    };
  };

  emitUI(e: EditorUIEvent) {
    for (const l of this.uiListeners) l(e);
  }

  /* ───────── mutations ───────── */

  addBlock(type: string, position: XY, opts: { from?: { nodeId: string; handleId: string }; to?: string; select?: boolean } = {}): string | null {
    const def = getBlock(type);
    if (!def) return null;
    if (def.kind === 'trigger' && this.hasTrigger()) return this.replaceTrigger(type);
    const node = makeBlockNode(def, position);
    const select = opts.select !== false;
    node.selected = select;
    const nodes = [...(select ? this.state.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)) : this.state.nodes), node];
    const edges = this.state.edges.map((e) => (e.selected ? { ...e, selected: false } : e));
    if (opts.from) {
      const src = this.getNode(opts.from.nodeId);
      if (isBlockNode(src) && def.kind !== 'trigger') edges.push(makeEdge(opts.from.nodeId, opts.from.handleId, node.id));
    }
    if (opts.to && def.outputs.length) {
      const tgt = this.getNode(opts.to);
      if (isBlockNode(tgt) && !isTriggerType(tgt.data.blockType)) edges.push(makeEdge(node.id, def.outputs[0].id, opts.to));
    }
    this.commit(nodes, edges);
    return node.id;
  }

  /** Swap the flow's trigger block, keeping its id/position and compatible outgoing edges. */
  replaceTrigger(type: string): string | null {
    const def = getBlock(type);
    const trig = findTrigger(this.state.nodes);
    if (!def || def.kind !== 'trigger') return null;
    if (!trig) return this.addBlock(type, { x: 0, y: 0 });
    const outs = def.outputs.map((o) => o.id);
    const nodes = this.state.nodes.map((n) =>
      n.id === trig.id ? ({ ...trig, selected: true, data: { blockType: type, values: defaultsFor(def.fields) } } as BlockRFNode) : n.selected ? { ...n, selected: false } : n,
    );
    const edges = this.state.edges.flatMap((e) => {
      if (e.source !== trig.id) return [e];
      if (outs.includes(e.sourceHandle ?? '')) return [e];
      if (!outs.length) return [];
      return [{ ...e, sourceHandle: outs[0] }];
    });
    this.commit(nodes, edges);
    return trig.id;
  }

  private mapNode(id: string, fn: (n: EditorNode) => EditorNode, historyKey?: string | false) {
    let changed = false;
    const nodes = this.state.nodes.map((n) => {
      if (n.id !== id) return n;
      const next = fn(n);
      if (next !== n) changed = true;
      return next;
    });
    if (changed) this.commit(nodes, this.state.edges, historyKey);
  }

  updateValue(nodeId: string, key: string, value: unknown) {
    this.mapNode(
      nodeId,
      (n) => {
        if (!isBlockNode(n)) return n;
        const values = { ...n.data.values };
        if (value === undefined) delete values[key];
        else values[key] = value;
        return { ...n, data: { ...n.data, values } };
      },
      `v:${nodeId}:${key}`,
    );
  }

  setLabel(nodeId: string, label: string) {
    this.mapNode(nodeId, (n) => (isBlockNode(n) ? { ...n, data: { ...n.data, label: label || undefined } } : n), `l:${nodeId}`);
  }

  setDisabled(ids: string[], disabled?: boolean) {
    const set = new Set(ids);
    const targets = this.state.nodes.filter((n): n is BlockRFNode => set.has(n.id) && isBlockNode(n));
    if (!targets.length) return;
    const value = disabled ?? !targets.every((n) => n.data.disabled);
    const nodes = this.state.nodes.map((n) => (set.has(n.id) && isBlockNode(n) ? { ...n, data: { ...n.data, disabled: value || undefined } } : n));
    this.commit(nodes, this.state.edges);
  }

  deleteNodes(ids: string[]) {
    if (!ids.length) return;
    const set = new Set(ids);
    const nodes = this.state.nodes.filter((n) => !set.has(n.id));
    const edges = this.state.edges.filter((e) => !set.has(e.source) && !set.has(e.target));
    this.commit(nodes, edges);
  }

  deleteSelection() {
    const ids = new Set(this.selectedIds());
    const selEdges = new Set(this.state.edges.filter((e) => e.selected).map((e) => e.id));
    if (!ids.size && !selEdges.size) return;
    const nodes = this.state.nodes.filter((n) => !ids.has(n.id));
    const edges = this.state.edges.filter((e) => !selEdges.has(e.id) && !ids.has(e.source) && !ids.has(e.target));
    this.commit(nodes, edges);
  }

  deleteEdge(id: string) {
    this.commit(this.state.nodes, this.state.edges.filter((e) => e.id !== id));
  }

  addNote(position: XY, text = ''): string {
    const id = uid('note');
    const note = noteToRF({ id, position, text, ...NOTE_DEFAULT });
    note.selected = true;
    this.commit([note, ...this.state.nodes.map((n) => (n.selected ? { ...n, selected: false } : n))], this.state.edges);
    return id;
  }

  updateNote(id: string, text: string) {
    this.mapNode(id, (n) => (isNoteNode(n) ? ({ ...n, data: { text } } as NoteRFNode) : n), `note:${id}`);
  }

  setMeta(patch: Partial<EditorMeta>) {
    this.set({ meta: { ...this.state.meta, ...patch }, version: this.state.version + 1 });
  }

  tidy() {
    const pos = layeredLayout(this.state.nodes, this.state.edges);
    if (!pos.size) return;
    const nodes = this.state.nodes.map((n) => {
      const p = pos.get(n.id);
      return p ? { ...n, position: p } : n;
    });
    this.commit(nodes, this.state.edges);
  }

  /* ───────── clipboard ───────── */

  private buildClip(ids: string[]): ClipData | null {
    const set = new Set(ids);
    const picked = this.state.nodes.filter((n) => set.has(n.id));
    if (!picked.length) return null;
    return {
      kind: 'genius/clip',
      nodes: clone(picked.filter(isBlockNode).map(rfToFlowNode)),
      notes: clone(picked.filter(isNoteNode).map(rfToNote)),
      edges: this.state.edges.filter((e) => set.has(e.source) && set.has(e.target)).map(rfToFlowEdge),
    };
  }

  /** Returns number of inserted nodes and whether a trigger was skipped. */
  private insertClip(clip: ClipData, offset: XY | { at: XY }): { count: number; skippedTrigger: boolean } {
    let hasTrigger = this.hasTrigger();
    let skippedTrigger = false;
    const idMap = new Map<string, string>();
    const all = [...clip.nodes.map((n) => n.position), ...clip.notes.map((n) => n.position)];
    const minX = Math.min(...all.map((p) => p.x));
    const minY = Math.min(...all.map((p) => p.y));
    const shift = (p: XY): XY => ('at' in offset ? { x: p.x - minX + offset.at.x, y: p.y - minY + offset.at.y } : { x: p.x + offset.x, y: p.y + offset.y });

    const added: EditorNode[] = [];
    for (const n of clip.nodes) {
      if (isTriggerType(n.type)) {
        if (hasTrigger) {
          skippedTrigger = true;
          continue;
        }
        hasTrigger = true;
      }
      const id = uid('n');
      idMap.set(n.id, id);
      added.push({ ...flowNodeToRF({ ...n, id, position: shift(n.position), data: clone(n.data) }), selected: true });
    }
    for (const n of clip.notes) {
      const id = uid('note');
      idMap.set(n.id, id);
      added.unshift({ ...noteToRF({ ...n, id, position: shift(n.position) }), selected: true });
    }
    if (!added.length) return { count: 0, skippedTrigger };
    const newEdges = clip.edges
      .filter((e) => idMap.has(e.source) && idMap.has(e.target))
      .map((e) => flowEdgeToRF({ ...e, id: uid('e'), source: idMap.get(e.source)!, target: idMap.get(e.target)! }));
    const notes = added.filter(isNoteNode);
    const blocks = added.filter(isBlockNode);
    const existing = this.state.nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
    this.commit([...notes, ...existing, ...blocks], [...this.state.edges.map((e) => (e.selected ? { ...e, selected: false } : e)), ...newEdges]);
    return { count: added.length, skippedTrigger };
  }

  copy(ids = this.selectedIds()): number {
    const clip = this.buildClip(ids);
    if (!clip) return 0;
    writeClip(clip);
    this.pasteCount = 0;
    return clip.nodes.length + clip.notes.length;
  }

  cut(ids = this.selectedIds()): number {
    const n = this.copy(ids);
    if (n) this.deleteNodes(ids);
    this.pasteCount = -1;
    return n;
  }

  paste(at?: XY) {
    const clip = readClip();
    if (!clip || (!clip.nodes.length && !clip.notes.length)) return { count: 0, skippedTrigger: false };
    this.pasteCount++;
    const step = 40 * Math.max(this.pasteCount, 0);
    return this.insertClip(clip, at ? { at } : { x: step, y: step });
  }

  duplicate(ids = this.selectedIds()) {
    const clip = this.buildClip(ids);
    if (!clip) return { count: 0, skippedTrigger: false };
    return this.insertClip(clip, { x: 40, y: 40 });
  }

  /** Free spot near a position (avoids stacking nodes on top of each other). */
  findFreeSpot(p: XY, width = 248, height = 90): XY {
    const pos = { ...p };
    const boxes = this.state.nodes.filter(isBlockNode).map((n) => ({ ...n.position, ...nodeSize(n) }));
    for (let i = 0; i < 40; i++) {
      const hit = boxes.some((b) => pos.x < b.x + b.width + 8 && pos.x + width + 8 > b.x && pos.y < b.y + b.height + 8 && pos.y + height + 8 > b.y);
      if (!hit) break;
      pos.y += 48;
    }
    return pos;
  }
}

/* ───────── React bindings ───────── */

export const EditorStoreContext = createContext<EditorStore | null>(null);

export function useEditorStore(): EditorStore {
  const s = useContext(EditorStoreContext);
  if (!s) throw new Error('useEditorStore must be used inside <EditorStoreContext.Provider>');
  return s;
}

let fallbackStore: EditorStore | null = null;
function getFallbackStore() {
  return (fallbackStore ??= new EditorStore(null, { name: '', description: '', enabled: true }));
}

export function useStoreSelector<T>(store: EditorStore, selector: (s: EditorState) => T, equal: (a: T, b: T) => boolean = Object.is): T {
  const ref = useRef<{ state: EditorState; selector: (s: EditorState) => T; value: T } | null>(null);
  const get = () => {
    const state = store.getState();
    const cur = ref.current;
    if (cur && cur.state === state && cur.selector === selector) return cur.value;
    const value = selector(state);
    if (cur && equal(cur.value, value)) {
      ref.current = { state, selector, value: cur.value };
      return cur.value;
    }
    ref.current = { state, selector, value };
    return value;
  };
  return useSyncExternalStore(store.subscribe, get, get);
}

export function useEditor<T>(selector: (s: EditorState) => T, equal?: (a: T, b: T) => boolean): T {
  return useStoreSelector(useEditorStore(), selector, equal);
}

/** Like useEditor but works outside an editor (read-only previews) by falling back to an empty store. */
export function useEditorOptional<T>(selector: (s: EditorState) => T, equal?: (a: T, b: T) => boolean): T {
  const s = useContext(EditorStoreContext);
  return useStoreSelector(s ?? getFallbackStore(), selector, equal);
}

export function shallowArrayEqual<T>(a: T[], b: T[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
