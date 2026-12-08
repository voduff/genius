import './types';
import { existsSync } from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { WORKER_ENTRY } from '@genius/runtime';
import { setupAuth } from './auth';
import { loadConfig, type Config } from './config';
import { SecretBox } from './crypto';
import { openDb } from './db';
import { HttpError } from './errors';
import { Supervisor, type SupervisorOptions } from './hosting/supervisor';
import { DiscordApi, type FetchLike } from './services/discord';
import { seedMarketplace } from './seed/marketplace';
import authRoutes from './routes/auth';
import overviewRoutes from './routes/overview';
import botRoutes from './routes/bots';
import hostingRoutes from './routes/hosting';
import discordRoutes from './routes/discord';
import flowRoutes from './routes/flows';
import dataRoutes from './routes/data';
import marketplaceRoutes from './routes/marketplace';

export interface BuildAppOptions {
  /** Overrides on top of env-derived config (tests pass a temp `dataDir`). */
  config?: Partial<Config>;
  /** fetch used for Discord REST calls (tests stub it). Defaults to global fetch. */
  fetch?: FetchLike;
  logger?: FastifyServerOptions['logger'];
  /** Supervisor tuning (backoff, timeouts) — mainly for tests. */
  supervisor?: Partial<SupervisorOptions>;
  /** Seed marketplace on first boot (default true). */
  seed?: boolean;
}

/**
 * Builds the Fastify app (routes, DB, supervisor) without listening or starting bots.
 * Call `app.supervisor.boot()` after listen to reset statuses and start autoStart bots.
 */
export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const config = loadConfig(opts.config);
  const app = Fastify({
    logger: opts.logger ?? { level: process.env.LOG_LEVEL ?? 'info' },
    bodyLimit: 5 * 1024 * 1024,
    trustProxy: config.production,
  });

  const db = openDb(config.dbPath);
  const box = new SecretBox(config.secret);
  const supervisor = new Supervisor(db, box, {
    workerEntry: config.workerEntry ?? WORKER_ENTRY,
    dbPath: config.dbPath,
    allowPrivateHttp: config.allowPrivateHttp,
    ...opts.supervisor,
  });

  app.decorate('config', config);
  app.decorate('db', db);
  app.decorate('box', box);
  app.decorate('discord', new DiscordApi(opts.fetch));
  app.decorate('supervisor', supervisor);
  app.decorate('sseClients', new Set<() => void>());

  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  setupAuth(app);

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send(err.fields ? { error: err.message, fields: err.fields } : { error: err.message });
    }
    const status: number = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    if (status === 429) return reply.code(429).send({ error: 'Too many requests — please wait a moment and try again.' });
    if (status >= 400 && status < 500) {
      return reply.code(status).send({ error: err.message || 'Bad request' });
    }
    req.log.error(err);
    return reply.code(500).send({ error: config.production ? 'Internal server error' : err?.message || 'Internal server error' });
  });

  const indexHtml = path.join(config.webDist, 'index.html');
  const serveWeb = config.production && existsSync(indexHtml);

  app.setNotFoundHandler((req, reply) => {
    const url = req.url.split('?')[0];
    if (url === '/api' || url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
    if (serveWeb && (req.method === 'GET' || req.method === 'HEAD')) return reply.sendFile('index.html');
    return reply.code(404).send({ error: 'Not found' });
  });

  await app.register(authRoutes);
  await app.register(overviewRoutes);
  await app.register(botRoutes);
  await app.register(hostingRoutes);
  await app.register(discordRoutes);
  await app.register(flowRoutes);
  await app.register(dataRoutes);
  await app.register(marketplaceRoutes);
  app.get('/api/health', async () => ({ ok: true }));

  if (serveWeb) {
    await app.register(fastifyStatic, { root: config.webDist, wildcard: true, index: ['index.html'] });
  }

  if (opts.seed !== false) seedMarketplace(db);

  app.addHook('preClose', async () => {
    for (const close of [...app.sseClients]) close();
  });
  app.addHook('onClose', async () => {
    await supervisor.shutdown();
    db.close();
  });

  return app;
}
