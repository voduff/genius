import type { FastifyInstance } from 'fastify';
import type { FlowGraph } from '@genius/shared';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { requireUser } from '../auth';
import { nowIso, parseJson } from '../db';
import { badRequest, forbidden, parse } from '../errors';
import { getOwnedBot } from '../services/bots';
import { getOwnedFlow, insertFlow, toFlow } from '../services/flows';
import {
  getItemRow,
  graphListingMeta,
  normalizeTags,
  SELECT_ITEM,
  snapshotGraph,
  toItem,
  toItemSummary,
  type MarketplaceRow,
} from '../services/marketplace';

const itemParams = z.object({ itemId: z.string().min(1).max(64) });

const listQuery = z.object({
  q: z.string().max(200).optional(),
  tag: z.string().max(50).optional(),
  kind: z.enum(['command', 'event']).optional().or(z.literal('').transform(() => undefined)),
  sort: z.enum(['popular', 'new', 'installs']).default('popular'),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  offset: z.coerce.number().int().min(0).default(0),
});

const tagsSchema = z.array(z.string().max(100)).max(20);

const publishSchema = z.object({
  flowId: z.string().min(1, 'Required'),
  name: z.string().trim().min(1, 'Required').max(80),
  description: z.string().trim().max(300).default(''),
  readme: z.string().max(50_000).optional(),
  tags: tagsSchema.default([]),
});

const updateSchema = z.object({
  name: z.string().trim().min(1, 'Required').max(80).optional(),
  description: z.string().trim().max(300).optional(),
  readme: z.string().max(50_000).optional(),
  tags: tagsSchema.optional(),
  flowId: z.string().min(1).optional(),
});

const installSchema = z.object({ botId: z.string().min(1, 'Required') });

const ORDER_BY: Record<string, string> = {
  popular: '(m.likes * 3 + m.installs) DESC, m.created_at DESC',
  new: 'm.created_at DESC',
  installs: 'm.installs DESC, m.created_at DESC',
};

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export default async function marketplaceRoutes(app: FastifyInstance) {
  const db = app.db;

  /** Snapshot an owned flow; rejects empty graphs. */
  function snapshotFlow(userId: string, flowId: string) {
    const flow = getOwnedFlow(db, userId, flowId);
    const graph = snapshotGraph(parseJson<FlowGraph>(flow.graph, { nodes: [], edges: [] }));
    if (!graph.nodes.length) throw badRequest('This flow is empty — add some blocks before publishing.', { flowId: 'Flow is empty' });
    return { flow, graph, meta: graphListingMeta(graph) };
  }

  app.get('/api/marketplace', async (req) => {
    const q = parse(listQuery, req.query);
    const where: string[] = [];
    const params: Record<string, unknown> = { viewer: req.user?.id ?? '' };
    if (q.q && q.q.trim()) {
      params.q = `%${likeEscape(q.q.trim().toLowerCase())}%`;
      where.push(`(lower(m.name) LIKE @q ESCAPE '\\' OR lower(m.description) LIKE @q ESCAPE '\\' OR m.tags LIKE @q ESCAPE '\\')`);
    }
    if (q.tag && q.tag.trim()) {
      params.tag = normalizeTags([q.tag])[0] ?? '';
      where.push('EXISTS (SELECT 1 FROM json_each(m.tags) t WHERE t.value = @tag)');
    }
    if (q.kind) {
      params.kind = q.kind;
      where.push('m.kind = @kind');
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM marketplace_items m ${w}`).get(params) as { n: number }).n;
    const rows = db
      .prepare(`${SELECT_ITEM} ${w} ORDER BY ${ORDER_BY[q.sort]} LIMIT @limit OFFSET @offset`)
      .all({ ...params, limit: q.limit, offset: q.offset }) as MarketplaceRow[];
    return { items: rows.map(toItemSummary), total };
  });

  app.get('/api/marketplace/tags', async () => {
    return db
      .prepare(
        `SELECT t.value AS tag, COUNT(*) AS count FROM marketplace_items m, json_each(m.tags) t
         GROUP BY t.value ORDER BY count DESC, tag ASC LIMIT 100`,
      )
      .all() as { tag: string; count: number }[];
  });

  app.get('/api/marketplace/mine', async (req) => {
    const user = requireUser(req);
    const rows = db
      .prepare(`${SELECT_ITEM} WHERE m.author_id = @author ORDER BY m.created_at DESC`)
      .all({ viewer: user.id, author: user.id }) as MarketplaceRow[];
    return rows.map(toItemSummary);
  });

  app.get('/api/marketplace/:itemId', async (req) => {
    const { itemId } = parse(itemParams, req.params);
    return toItem(getItemRow(db, itemId, req.user?.id ?? null));
  });

  app.post('/api/marketplace', async (req, reply) => {
    const user = requireUser(req);
    const body = parse(publishSchema, req.body);
    const { flow, graph, meta } = snapshotFlow(user.id, body.flowId);
    const id = nanoid(16);
    const now = nowIso();
    db.transaction(() => {
      db.prepare(
        `INSERT INTO marketplace_items (id, author_id, source_flow_id, name, description, readme, tags, kind, trigger_type, block_types, node_count, graph, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        user.id,
        flow.id,
        body.name,
        body.description,
        body.readme ?? '',
        JSON.stringify(normalizeTags(body.tags)),
        meta.kind,
        meta.triggerType,
        JSON.stringify(meta.blockTypes),
        meta.nodeCount,
        JSON.stringify(graph),
        now,
        now,
      );
      db.prepare('UPDATE flows SET marketplace_item_id = ? WHERE id = ?').run(id, flow.id);
    })();
    reply.code(201);
    return toItem(getItemRow(db, id, user.id));
  });

  app.patch('/api/marketplace/:itemId', async (req) => {
    const user = requireUser(req);
    const { itemId } = parse(itemParams, req.params);
    const item = getItemRow(db, itemId, user.id);
    if (item.author_id !== user.id) throw forbidden('Only the author can edit this listing');
    const body = parse(updateSchema, req.body);

    const sets: string[] = [];
    const vals: unknown[] = [];
    const set = (col: string, v: unknown) => {
      sets.push(`${col} = ?`);
      vals.push(v);
    };
    if (body.name !== undefined) set('name', body.name);
    if (body.description !== undefined) set('description', body.description);
    if (body.readme !== undefined) set('readme', body.readme);
    if (body.tags !== undefined) set('tags', JSON.stringify(normalizeTags(body.tags)));
    let sourceFlow: string | null = null;
    if (body.flowId !== undefined) {
      const { flow, graph, meta } = snapshotFlow(user.id, body.flowId);
      set('graph', JSON.stringify(graph));
      set('kind', meta.kind);
      set('trigger_type', meta.triggerType);
      set('block_types', JSON.stringify(meta.blockTypes));
      set('node_count', meta.nodeCount);
      set('source_flow_id', flow.id);
      sets.push('version = version + 1');
      sourceFlow = flow.id;
    }
    if (sets.length) {
      set('updated_at', nowIso());
      db.transaction(() => {
        db.prepare(`UPDATE marketplace_items SET ${sets.join(', ')} WHERE id = ?`).run(...vals, itemId);
        if (sourceFlow) db.prepare('UPDATE flows SET marketplace_item_id = ? WHERE id = ?').run(itemId, sourceFlow);
      })();
    }
    return toItem(getItemRow(db, itemId, user.id));
  });

  app.delete('/api/marketplace/:itemId', async (req) => {
    const user = requireUser(req);
    const { itemId } = parse(itemParams, req.params);
    const item = getItemRow(db, itemId, user.id);
    if (item.author_id !== user.id) throw forbidden('Only the author can delete this listing');
    db.prepare('DELETE FROM marketplace_items WHERE id = ?').run(itemId);
    return { ok: true };
  });

  app.post('/api/marketplace/:itemId/like', async (req) => {
    const user = requireUser(req);
    const { itemId } = parse(itemParams, req.params);
    getItemRow(db, itemId, user.id);
    return db.transaction(() => {
      const removed = db.prepare('DELETE FROM marketplace_likes WHERE item_id = ? AND user_id = ?').run(itemId, user.id).changes > 0;
      if (!removed) db.prepare('INSERT INTO marketplace_likes (item_id, user_id, created_at) VALUES (?, ?, ?)').run(itemId, user.id, nowIso());
      const { n } = db.prepare('SELECT COUNT(*) AS n FROM marketplace_likes WHERE item_id = ?').get(itemId) as { n: number };
      db.prepare('UPDATE marketplace_items SET likes = ? WHERE id = ?').run(n, itemId);
      return { liked: !removed, likes: n };
    })();
  });

  app.post('/api/marketplace/:itemId/install', async (req, reply) => {
    const user = requireUser(req);
    const { itemId } = parse(itemParams, req.params);
    const body = parse(installSchema, req.body);
    const item = getItemRow(db, itemId, user.id);
    const bot = getOwnedBot(db, user.id, body.botId);
    const graph = parseJson<FlowGraph>(item.graph, { nodes: [], edges: [] });
    const flowRow = db.transaction(() => {
      const row = insertFlow(
        db,
        nanoid(16),
        { botId: bot.id, name: item.name.slice(0, 100), description: item.description, graph, enabled: true, marketplaceItemId: item.id },
        nowIso(),
      );
      db.prepare('UPDATE marketplace_items SET installs = installs + 1 WHERE id = ?').run(item.id);
      return row;
    })();
    app.supervisor.notifyChanged(bot.id);
    reply.code(201);
    return toFlow(flowRow);
  });
}
