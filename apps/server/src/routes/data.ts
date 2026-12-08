import type { FastifyInstance } from 'fastify';
import type { KvEntry, KvScope } from '@genius/shared';
import { z } from 'zod';
import { requireUser } from '../auth';
import { parseJson } from '../db';
import { badRequest, notFound, parse } from '../errors';
import { getOwnedBot } from '../services/bots';
import { botIdParams } from './bots';

const SCOPES = ['global', 'guild', 'user', 'member', 'channel'] as const;
const MAX_VALUE_BYTES = 256 * 1024;

interface KvRow {
  id: number;
  bot_id: string;
  scope: KvScope;
  scope_id: string;
  key: string;
  value: string;
  updated_at: string;
}

function toKv(r: KvRow): KvEntry {
  return { id: r.id, scope: r.scope, scopeId: r.scope_id, key: r.key, value: parseJson<unknown>(r.value, r.value), updatedAt: r.updated_at };
}

const listQuery = z.object({
  scope: z.enum(SCOPES).optional().or(z.literal('').transform(() => undefined)),
  q: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const putSchema = z.object({
  scope: z.enum(SCOPES),
  scopeId: z.string().trim().max(100).default(''),
  key: z.string().trim().min(1, 'Required').max(200),
  value: z.unknown().refine((v) => v !== undefined, 'Required'),
});

const entryParams = z.object({ botId: z.string().min(1).max(64), entryId: z.coerce.number().int().positive() });

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export default async function dataRoutes(app: FastifyInstance) {
  const db = app.db;

  app.get('/api/bots/:botId/data', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    const q = parse(listQuery, req.query);
    const where = ['bot_id = ?'];
    const args: unknown[] = [botId];
    if (q.scope) {
      where.push('scope = ?');
      args.push(q.scope);
    }
    if (q.q && q.q.trim()) {
      const like = `%${likeEscape(q.q.trim())}%`;
      where.push(`(key LIKE ? ESCAPE '\\' OR scope_id LIKE ? ESCAPE '\\')`);
      args.push(like, like);
    }
    const w = where.join(' AND ');
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM bot_kv WHERE ${w}`).get(...args) as { n: number }).n;
    const rows = db
      .prepare(`SELECT * FROM bot_kv WHERE ${w} ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...args, q.limit, q.offset) as KvRow[];
    return { entries: rows.map(toKv), total };
  });

  app.put('/api/bots/:botId/data', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    const body = parse(putSchema, req.body);
    const scopeId = body.scope === 'global' ? '' : body.scopeId;
    if (body.scope !== 'global' && !scopeId) throw badRequest('Scope ID is required for this scope', { scopeId: 'Required' });
    const json = JSON.stringify(body.value);
    if (Buffer.byteLength(json) > MAX_VALUE_BYTES) throw badRequest('Value is too large (max 256 KB)', { value: 'Too large' });
    const row = db
      .prepare(
        `INSERT INTO bot_kv (bot_id, scope, scope_id, key, value, updated_at)
         VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
         ON CONFLICT (bot_id, scope, scope_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
         RETURNING *`,
      )
      .get(botId, body.scope, scopeId, body.key, json) as KvRow;
    return toKv(row);
  });

  app.delete('/api/bots/:botId/data/:entryId', async (req) => {
    const user = requireUser(req);
    const { botId, entryId } = parse(entryParams, req.params);
    getOwnedBot(db, user.id, botId);
    const r = db.prepare('DELETE FROM bot_kv WHERE id = ? AND bot_id = ?').run(entryId, botId);
    if (!r.changes) throw notFound('Entry');
    return { ok: true };
  });

  app.delete('/api/bots/:botId/data', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    db.prepare('DELETE FROM bot_kv WHERE bot_id = ?').run(botId);
    return { ok: true };
  });
}
