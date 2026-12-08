import type { FlowGraph, Flow, FlowKind, FlowSummary, RuntimeFlow } from '@genius/shared';
import { flowKindForTrigger, getBlock } from '@genius/shared';
import { z } from 'zod';
import { parseJson, type DB } from '../db';
import { notFound } from '../errors';

export interface FlowRow {
  id: string;
  bot_id: string;
  name: string;
  description: string;
  enabled: number;
  graph: string;
  trigger_type: string | null;
  kind: FlowKind;
  node_count: number;
  marketplace_item_id: string | null;
  created_at: string;
  updated_at: string;
}

const xy = z.object({ x: z.number().finite(), y: z.number().finite() });

/** Shape validation only — semantic graph issues are reported as warnings, never rejected. */
export const graphSchema = z
  .object({
    nodes: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100),
            type: z.string().min(1).max(100),
            position: xy,
            data: z.record(z.string(), z.unknown()).default({}),
            label: z.string().max(200).optional(),
            disabled: z.boolean().optional(),
          })
          .passthrough(),
      )
      .max(1000),
    edges: z
      .array(
        z
          .object({
            id: z.string().min(1).max(200),
            source: z.string().min(1),
            sourceHandle: z.string().min(1),
            target: z.string().min(1),
            targetHandle: z.literal('in').optional(),
          })
          .passthrough(),
      )
      .max(5000),
    notes: z
      .array(
        z
          .object({
            id: z.string().min(1),
            position: xy,
            text: z.string().max(10_000),
            width: z.number().optional(),
            height: z.number().optional(),
          })
          .passthrough(),
      )
      .max(500)
      .optional(),
    viewport: z.object({ x: z.number(), y: z.number(), zoom: z.number() }).optional(),
  })
  .passthrough() as unknown as z.ZodType<FlowGraph>;

export interface GraphMeta {
  triggerType: string | null;
  kind: FlowKind;
  nodeCount: number;
}

/** Denormalized fields derived from a graph on every save. */
export function deriveMeta(graph: FlowGraph): GraphMeta {
  const trigger =
    graph.nodes.find((n) => getBlock(n.type)?.kind === 'trigger') ?? graph.nodes.find((n) => n.type.startsWith('trigger.'));
  const triggerType = trigger?.type ?? null;
  return { triggerType, kind: flowKindForTrigger(triggerType), nodeCount: graph.nodes.length };
}

/** Field defaults for a block (deep-copied). */
export function blockDefaults(type: string): Record<string, unknown> {
  const def = getBlock(type);
  const data: Record<string, unknown> = {};
  for (const f of def?.fields ?? []) if (f.default !== undefined) data[f.key] = structuredClone(f.default);
  return data;
}

export function bootstrapGraph(triggerType: string, flowName?: string, flowDescription?: string): FlowGraph {
  const data = blockDefaults(triggerType);
  const def = getBlock(triggerType);
  const has = (key: string) => def?.fields.some((f) => f.key === key);
  // Prefill command name/description from the flow so a fresh command is valid immediately.
  if (flowKindForTrigger(triggerType) === 'command' && flowName) {
    if (has('name') && !data.name) {
      data.name = triggerType === 'trigger.slash_command'
        ? flowName.toLowerCase().trim().replace(/^\//, '').replace(/[^\p{L}\p{N}_ -]/gu, '').replace(/\s+/g, '-').slice(0, 32)
        : flowName.trim().slice(0, 32);
    }
    if (has('description') && !data.description) data.description = (flowDescription?.trim() || flowName.trim()).slice(0, 100);
  }
  return { nodes: [{ id: 'trigger', type: triggerType, position: { x: 0, y: 0 }, data }], edges: [] };
}

export function toFlowSummary(row: FlowRow): FlowSummary {
  return {
    id: row.id,
    botId: row.bot_id,
    name: row.name,
    description: row.description,
    kind: row.kind,
    triggerType: row.trigger_type,
    enabled: !!row.enabled,
    nodeCount: row.node_count,
    marketplaceItemId: row.marketplace_item_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toFlow(row: FlowRow): Flow {
  return { ...toFlowSummary(row), graph: parseJson<FlowGraph>(row.graph, { nodes: [], edges: [] }) };
}

/** Flow whose bot belongs to the user, or 404. */
export function getOwnedFlow(db: DB, userId: string, flowId: string): FlowRow {
  const row = db
    .prepare('SELECT f.* FROM flows f JOIN bots b ON b.id = f.bot_id WHERE f.id = ? AND b.user_id = ?')
    .get(flowId, userId) as FlowRow | undefined;
  if (!row) throw notFound('Flow');
  return row;
}

export function getFlowRow(db: DB, flowId: string): FlowRow | undefined {
  return db.prepare('SELECT * FROM flows WHERE id = ?').get(flowId) as FlowRow | undefined;
}

export interface InsertFlowInput {
  botId: string;
  name: string;
  description: string;
  graph: FlowGraph;
  enabled: boolean;
  marketplaceItemId?: string | null;
}

export function insertFlow(db: DB, id: string, input: InsertFlowInput, now: string): FlowRow {
  const meta = deriveMeta(input.graph);
  db.prepare(
    `INSERT INTO flows (id, bot_id, name, description, enabled, graph, trigger_type, kind, node_count, marketplace_item_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.botId,
    input.name,
    input.description,
    input.enabled ? 1 : 0,
    JSON.stringify(input.graph),
    meta.triggerType,
    meta.kind,
    meta.nodeCount,
    input.marketplaceItemId ?? null,
    now,
    now,
  );
  return getFlowRow(db, id)!;
}

/** Enabled flows of a bot in the shape the worker expects. */
export function runtimeFlows(db: DB, botId: string): RuntimeFlow[] {
  const rows = db.prepare('SELECT * FROM flows WHERE bot_id = ? AND enabled = 1 ORDER BY created_at ASC').all(botId) as FlowRow[];
  return rows.map((r) => ({ id: r.id, name: r.name, enabled: true, graph: parseJson<FlowGraph>(r.graph, { nodes: [], edges: [] }) }));
}
