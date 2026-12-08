/**
 * Flow graph format — the persisted shape of a command/event built in the editor.
 *
 * Execution model:
 *  - Every flow has exactly ONE trigger node (BlockDef.kind === 'trigger').
 *  - Edges are *execution* edges: they go from a node's output handle (sourceHandle, one of
 *    BlockDef.outputs[].id) to another node's single input (targetHandle is always 'in').
 *  - Data moves through the run context, not wires: blocks read values via template strings
 *    (e.g. "{user.username}", "{option.amount}", "{var.weather.temp}") and write results into
 *    variables (usually a field with type 'variable', conventionally keyed `outputVar`).
 *  - One output handle may connect to several targets; they run sequentially in edge order.
 */

export interface XY {
  x: number;
  y: number;
}

export interface FlowNode {
  id: string;
  /** BlockDef.type, e.g. "action.send_message" */
  type: string;
  position: XY;
  /** Field values keyed by FieldDef.key. */
  data: Record<string, unknown>;
  /** Optional user label shown on the node instead of the block label. */
  label?: string;
  /** Disabled nodes are skipped (execution continues through their 'next' output if present). */
  disabled?: boolean;
}

export interface FlowEdge {
  id: string;
  source: string;
  /** Output handle id on the source node (BlockDef.outputs[].id). */
  sourceHandle: string;
  target: string;
  /** Always 'in' — blocks have a single execution input. */
  targetHandle?: 'in';
}

/** Freeform sticky note on the canvas; ignored by the runtime. */
export interface FlowNote {
  id: string;
  position: XY;
  text: string;
  width?: number;
  height?: number;
}

export interface FlowGraph {
  nodes: FlowNode[];
  edges: FlowEdge[];
  notes?: FlowNote[];
  viewport?: { x: number; y: number; zoom: number };
}

export const EMPTY_GRAPH: FlowGraph = { nodes: [], edges: [] };
