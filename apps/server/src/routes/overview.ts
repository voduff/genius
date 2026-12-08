import type { FastifyInstance } from 'fastify';
import type { Overview } from '@genius/shared';
import { requireUser } from '../auth';

export default async function overviewRoutes(app: FastifyInstance) {
  app.get('/api/overview', async (req): Promise<Overview> => {
    const user = requireUser(req);
    const db = app.db;
    const bots = db
      .prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(status = 'running'), 0) AS running FROM bots WHERE user_id = ?`)
      .get(user.id) as { n: number; running: number };
    const flows = db.prepare('SELECT COUNT(*) AS n FROM flows f JOIN bots b ON b.id = f.bot_id WHERE b.user_id = ?').get(user.id) as {
      n: number;
    };
    const sinceHour = Math.floor(Date.now() / 3_600_000) - 23;
    const metrics = db
      .prepare(
        `SELECT COALESCE(SUM(m.executions), 0) AS executions, COALESCE(SUM(m.errors), 0) AS errors
         FROM bot_metrics m JOIN bots b ON b.id = m.bot_id WHERE b.user_id = ? AND m.hour >= ?`,
      )
      .get(user.id, sinceHour) as { executions: number; errors: number };
    const market = db
      .prepare('SELECT COUNT(*) AS n, COALESCE(SUM(installs), 0) AS installs FROM marketplace_items WHERE author_id = ?')
      .get(user.id) as { n: number; installs: number };
    return {
      bots: bots.n,
      botsRunning: bots.running,
      flows: flows.n,
      executions24h: metrics.executions,
      errors24h: metrics.errors,
      published: market.n,
      installsReceived: market.installs,
    };
  });
}
