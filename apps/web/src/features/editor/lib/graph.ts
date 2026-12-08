import type { Edge, Node } from '@xyflow/react';
import { getBlock, type BlockDef, type FieldDef, type FlowEdge, type FlowGraph, type FlowNode, type FlowNote } from '@genius/shared';

/* ───────── React Flow node/edge shapes used by the editor ───────── */

export interface BlockNodeData extends Record<string, unknown> {
  blockType: string;
  /** FlowNode.data — field values keyed by FieldDef.key */
  values: Record<string, unknown>;
  label?: string;
  disabled?: boolean;
}

export interface NoteNodeData extends Record<string, unknown> {
  text: string;
}

export type BlockRFNode = Node<BlockNodeData, 'block'>;
export type NoteRFNode = Node<NoteNodeData, 'note'>;
export type EditorNode = BlockRFNode | NoteRFNode;
export type EditorEdge = Edge;

export const NODE_WIDTH = 248;
export const NOTE_DEFAULT = { width: 240, height: 140 };
export const EDGE_TYPE = 'flow';

export function isBlockNode(n: EditorNode | undefined | null): n is BlockRFNode {
  return !!n && n.type === 'block';
}
export function isNoteNode(n: EditorNode | undefined | null): n is NoteRFNode {
  return !!n && n.type === 'note';
}

export function isTriggerType(type: string): boolean {
  return getBlock(type)?.kind === 'trigger';
}

export function findTrigger(nodes: EditorNode[]): BlockRFNode | undefined {
  for (const n of nodes) if (isBlockNode(n) && isTriggerType(n.data.blockType)) return n;
  return undefined;
}

let counter = 0;
export function uid(prefix = 'n'): string {
  counter = (counter + 1) % 1296;
  return `${prefix}_${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 6)}${counter.toString(36)}`;
}

export function clone<T>(v: T): T {
  if (v === undefined || v === null || typeof v !== 'object') return v;
  try {
    return structuredClone(v);
  } catch {
    return JSON.parse(JSON.stringify(v)) as T;
  }
}

/** Initial values for a set of fields (applied when a node / list item is created). */
export function defaultsFor(fields: FieldDef[] | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields ?? []) if (f.default !== undefined) out[f.key] = clone(f.default);
  return out;
}

export function makeBlockNode(def: BlockDef, position: { x: number; y: number }, id = uid('n')): BlockRFNode {
  return { id, type: 'block', position, data: { blockType: def.type, values: defaultsFor(def.fields) } };
}

export function makeEdge(source: string, sourceHandle: string, target: string): EditorEdge {
  return { id: uid('e'), source, sourceHandle, target, targetHandle: 'in', type: EDGE_TYPE };
}

/* ───────── FlowGraph ⇄ React Flow ───────── */

export function flowNodeToRF(n: FlowNode): BlockRFNode {
  return {
    id: n.id,
    type: 'block',
    position: { x: n.position?.x ?? 0, y: n.position?.y ?? 0 },
    data: { blockType: n.type, values: { ...(n.data ?? {}) }, label: n.label, disabled: n.disabled },
  };
}

export function noteToRF(n: FlowNote): NoteRFNode {
  return {
    id: n.id,
    type: 'note',
    position: { x: n.position?.x ?? 0, y: n.position?.y ?? 0 },
    width: n.width ?? NOTE_DEFAULT.width,
    height: n.height ?? NOTE_DEFAULT.height,
    data: { text: n.text ?? '' },
    zIndex: -1,
  };
}

export function flowEdgeToRF(e: FlowEdge): EditorEdge {
  return { id: e.id, source: e.source, sourceHandle: e.sourceHandle, target: e.target, targetHandle: 'in', type: EDGE_TYPE };
}

export function fromFlowGraph(graph: FlowGraph | null | undefined): { nodes: EditorNode[]; edges: EditorEdge[] } {
  const g = graph ?? { nodes: [], edges: [] };
  const nodes: EditorNode[] = [...(g.notes ?? []).map(noteToRF), ...(g.nodes ?? []).map(flowNodeToRF)];
  const ids = new Set(nodes.map((n) => n.id));
  const edges = (g.edges ?? []).filter((e) => ids.has(e.source) && ids.has(e.target)).map(flowEdgeToRF);
  return { nodes, edges };
}

export function rfToFlowNode(n: BlockRFNode): FlowNode {
  const out: FlowNode = { id: n.id, type: n.data.blockType, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) }, data: n.data.values };
  if (n.data.label) out.label = n.data.label;
  if (n.data.disabled) out.disabled = true;
  return out;
}

export function rfToNote(n: NoteRFNode): FlowNote {
  return {
    id: n.id,
    position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
    text: n.data.text,
    width: Math.round(n.width ?? n.measured?.width ?? NOTE_DEFAULT.width),
    height: Math.round(n.height ?? n.measured?.height ?? NOTE_DEFAULT.height),
  };
}

export function rfToFlowEdge(e: EditorEdge): FlowEdge {
  return { id: e.id, source: e.source, sourceHandle: e.sourceHandle ?? 'next', target: e.target, targetHandle: 'in' };
}

export function toFlowGraph(nodes: EditorNode[], edges: EditorEdge[], viewport?: FlowGraph['viewport']): FlowGraph {
  const g: FlowGraph = {
    nodes: nodes.filter(isBlockNode).map(rfToFlowNode),
    edges: edges.map(rfToFlowEdge),
    notes: nodes.filter(isNoteNode).map(rfToNote),
  };
  if (viewport) g.viewport = { x: Math.round(viewport.x), y: Math.round(viewport.y), zoom: Math.round(viewport.zoom * 1000) / 1000 };
  return g;
}

/** Display label of a node (custom label or block label). */
export function nodeTitle(n: BlockRFNode): string {
  return n.data.label?.trim() || getBlock(n.data.blockType)?.label || n.data.blockType;
}

export function nodeSize(n: EditorNode): { width: number; height: number } {
  return {
    width: n.measured?.width ?? n.width ?? (isNoteNode(n) ? NOTE_DEFAULT.width : NODE_WIDTH),
    height: n.measured?.height ?? n.height ?? (isNoteNode(n) ? NOTE_DEFAULT.height : 80),
  };
}
