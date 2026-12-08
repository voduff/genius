import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth';
import { parse } from '../errors';
import { getOwnedBot, toBot } from '../services/bots';
import type { BotEvent } from '../hosting/supervisor';
import { botIdParams } from './bots';

const logsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(5000).default(200),
  level: z.enum(['debug', 'info', 'warn', 'error']).optional().or(z.literal('').transform(() => undefined)),
});

const HEARTBEAT_MS = 20_000;

export default async function hostingRoutes(app: FastifyInstance) {
  const db = app.db;
  const sup = app.supervisor;

  app.post('/api/bots/:botId/start', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    sup.start(botId, { manual: true });
    return toBot(getOwnedBot(db, user.id, botId));
  });

  app.post('/api/bots/:botId/stop', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    await sup.stop(botId);
    return toBot(getOwnedBot(db, user.id, botId));
  });

  app.post('/api/bots/:botId/restart', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    const bot = getOwnedBot(db, user.id, botId);
    if (!bot.token_enc) sup.start(botId); // throws the "token required" 400
    await sup.restart(botId);
    return toBot(getOwnedBot(db, user.id, botId));
  });

  app.get('/api/bots/:botId/stats', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    return sup.getStats(botId);
  });

  app.get('/api/bots/:botId/logs', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    const q = parse(logsQuery, req.query);
    return sup.logs.list(botId, q.limit, q.level);
  });

  app.delete('/api/bots/:botId/logs', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    sup.logs.clear(botId);
    return { ok: true };
  });

  /** Server-Sent Events: `log` (LogEntry), `status` (BotStatusEvent), `stats` (BotStats). */
  app.get('/api/bots/:botId/events', async (req, reply) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    const bot = getOwnedBot(db, user.id, botId);

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const write = (e: BotEvent) => {
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`);
    };

    res.write('retry: 3000\n\n');
    const status = sup.getStatus(botId) ?? { status: bot.status, statusMessage: bot.status_message };
    write({ event: 'status', data: status });
    write({ event: 'stats', data: sup.getStats(botId) });

    const unsubscribe = sup.subscribe(botId, write);
    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n');
    }, HEARTBEAT_MS);

    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      app.sseClients.delete(cleanup);
      if (!res.writableEnded) res.end();
    };
    req.raw.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
    app.sseClients.add(cleanup);
  });
}

declare module 'fastify' {
  interface FastifyInstance {
    /** Open SSE streams (closed on server shutdown). */
    sseClients: Set<() => void>;
  }
}
