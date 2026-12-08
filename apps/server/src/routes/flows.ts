import type { FastifyInstance } from 'fastify';
import { getBlock, validateGraph, type FlowGraph, type GraphIssue } from '@genius/shared';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { requireUser } from '../auth';
import { nowIso, parseJson } from '../db';
import { badRequest, parse } from '../errors';
import { getOwnedBot } from '../services/bots';
import {
  bootstrapGraph,
  deriveMeta,
  getFlowRow,
  getOwnedFlow,
  graphSchema,
  insertFlow,
  toFlow,
  toFlowSummary,
  type FlowRow,
} from '../services/flows';
import { botIdParams } from './bots';

const flowIdParams = z.object({ flowId: z.string().min(1).max(64) });

const createSchema = z.object({
  name: z.string().trim().min(1, 'Required').max(100),
  description: z.string().max(1000).optional(),
  triggerType: z.string().min(1).max(100).optional(),
  graph: graphSchema.optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1, 'Required').max(100).optional(),
  description: z.string().max(1000).optional(),
  enabled: z.boolean().optional(),
  graph: graphSchema.optional(),
});

/** validateGraph is advisory only; a buggy validator must never block saves. */
function warningsFor(graph: FlowGraph): GraphIssue[] {
  try {
    return validateGraph(graph);
  } catch {
    return [];
  }
}

export default async function flowRoutes(app: FastifyInstance) {
  const db = app.db;

  app.get('/api/bots/:botId/flows', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    const rows = db.prepare('SELECT * FROM flows WHERE bot_id = ? ORDER BY created_at ASC').all(botId) as FlowRow[];
    return rows.map(toFlowSummary);
  });

  app.post('/api/bots/:botId/flows', async (req, reply) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    const body = parse(createSchema, req.body);

    let graph: FlowGraph;
    if (body.graph) graph = body.graph;
    else if (body.triggerType) {
      const def = getBlock(body.triggerType);
      if (!def || def.kind !== 'trigger') throw badRequest('Unknown trigger type', { triggerType: 'Unknown trigger type' });
      graph = bootstrapGraph(body.triggerType, body.name, body.description);
    } else graph = { nodes: [], edges: [] };

    const id = nanoid(16);
    const row = insertFlow(db, id, { botId, name: body.name, description: body.description ?? '', graph, enabled: true }, nowIso());
    app.supervisor.notifyChanged(botId);
    reply.code(201);
    return { ...toFlow(row), warnings: warningsFor(graph) };
  });

  app.get('/api/flows/:flowId', async (req) => {
    const user = requireUser(req);
    const { flowId } = parse(flowIdParams, req.params);
    return toFlow(getOwnedFlow(db, user.id, flowId));
  });

  app.patch('/api/flows/:flowId', async (req) => {
    const user = requireUser(req);
    const { flowId } = parse(flowIdParams, req.params);
    const flow = getOwnedFlow(db, user.id, flowId);
    const body = parse(updateSchema, req.body);

    const sets: string[] = [];
    const vals: unknown[] = [];
    const set = (col: string, v: unknown) => {
      sets.push(`${col} = ?`);
      vals.push(v);
    };
    if (body.name !== undefined) set('name', body.name);
    if (body.description !== undefined) set('description', body.description);
    if (body.enabled !== undefined) set('enabled', body.enabled ? 1 : 0);
    if (body.graph !== undefined) {
      const meta = deriveMeta(body.graph);
      set('graph', JSON.stringify(body.graph));
      set('trigger_type', meta.triggerType);
      set('kind', meta.kind);
      set('node_count', meta.nodeCount);
    }
    if (sets.length) {
      set('updated_at', nowIso());
      db.prepare(`UPDATE flows SET ${sets.join(', ')} WHERE id = ?`).run(...vals, flowId);
      app.supervisor.notifyChanged(flow.bot_id);
    }
    const row = getFlowRow(db, flowId)!;
    const out = toFlow(row);
    return { ...out, warnings: warningsFor(out.graph) };
  });

  app.delete('/api/flows/:flowId', async (req) => {
    const user = requireUser(req);
    const { flowId } = parse(flowIdParams, req.params);
    const flow = getOwnedFlow(db, user.id, flowId);
    db.prepare('DELETE FROM flows WHERE id = ?').run(flowId);
    app.supervisor.notifyChanged(flow.bot_id);
    return { ok: true };
  });

  app.post('/api/flows/:flowId/duplicate', async (req, reply) => {
    const user = requireUser(req);
    const { flowId } = parse(flowIdParams, req.params);
    const src = getOwnedFlow(db, user.id, flowId);
    const graph = parseJson<FlowGraph>(src.graph, { nodes: [], edges: [] });
    // Copies start disabled so a duplicated slash command doesn't collide with the original.
    const row = insertFlow(
      db,
      nanoid(16),
      { botId: src.bot_id, name: `${src.name} (copy)`.slice(0, 100), description: src.description, graph, enabled: false },
      nowIso(),
    );
    reply.code(201);
    return toFlow(row);
  });
}
