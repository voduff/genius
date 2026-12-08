import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { requireUser } from '../auth';
import { nowIso } from '../db';
import { badRequest, parse } from '../errors';
import { DEFAULT_PRESENCE, getOwnedBot, listBots, toBot } from '../services/bots';
import { DiscordAuthError, DiscordUnavailableError, type BotIdentity } from '../services/discord';

const presenceSchema = z.object({
  status: z.enum(['online', 'idle', 'dnd', 'invisible']),
  activityType: z.enum(['Playing', 'Streaming', 'Listening', 'Watching', 'Competing', 'Custom']).nullable(),
  activityText: z.string().max(128).default(''),
  streamUrl: z.string().url().max(500).optional().or(z.literal('').transform(() => undefined)),
});

const snowflake = z.string().trim().regex(/^\d{15,22}$/, 'Must be a Discord ID');

const createSchema = z.object({
  name: z.string().trim().min(1, 'Required').max(64),
  token: z.string().trim().max(200).optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1, 'Required').max(64).optional(),
  token: z.string().trim().max(200).optional(),
  presence: presenceSchema.optional(),
  autoRestart: z.boolean().optional(),
  autoStart: z.boolean().optional(),
  devGuildId: snowflake.nullable().optional().or(z.literal('').transform(() => null)),
});

export const botIdParams = z.object({ botId: z.string().min(1).max(64) });

export default async function botRoutes(app: FastifyInstance) {
  const db = app.db;

  /** Validates a token with Discord, mapping failures to 400 `{ error, fields: { token } }`. */
  async function checkToken(token: string): Promise<BotIdentity> {
    try {
      return await app.discord.validateToken(token);
    } catch (err) {
      if (err instanceof DiscordAuthError) throw badRequest('Invalid bot token — Discord rejected it.', { token: 'Invalid bot token' });
      if (err instanceof DiscordUnavailableError) throw badRequest(err.message, { token: 'Could not verify token with Discord' });
      throw err;
    }
  }

  app.get('/api/bots', async (req) => listBots(db, requireUser(req).id).map(toBot));

  app.post('/api/bots', async (req, reply) => {
    const user = requireUser(req);
    const body = parse(createSchema, req.body);
    const identity = body.token ? await checkToken(body.token) : null;
    const id = nanoid(16);
    const now = nowIso();
    db.prepare(
      `INSERT INTO bots (id, user_id, name, token_enc, application_id, discord_username, avatar_url, presence, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      user.id,
      body.name,
      body.token ? app.box.encrypt(body.token) : null,
      identity?.applicationId ?? null,
      identity?.username ?? null,
      identity?.avatarUrl ?? null,
      JSON.stringify(DEFAULT_PRESENCE),
      now,
      now,
    );
    reply.code(201);
    return toBot(getOwnedBot(db, user.id, id));
  });

  app.get('/api/bots/:botId', async (req) => {
    const { botId } = parse(botIdParams, req.params);
    return toBot(getOwnedBot(db, requireUser(req).id, botId));
  });

  app.patch('/api/bots/:botId', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    const bot = getOwnedBot(db, user.id, botId);
    const body = parse(updateSchema, req.body);

    const sets: string[] = [];
    const vals: unknown[] = [];
    const set = (col: string, v: unknown) => {
      sets.push(`${col} = ?`);
      vals.push(v);
    };

    let tokenChanged = false;
    let tokenCleared = false;
    if (body.token !== undefined) {
      if (body.token === '') {
        set('token_enc', null);
        set('application_id', null);
        set('discord_username', null);
        set('avatar_url', null);
        tokenCleared = !!bot.token_enc;
      } else {
        const identity = await checkToken(body.token);
        set('token_enc', app.box.encrypt(body.token));
        set('application_id', identity.applicationId);
        set('discord_username', identity.username);
        set('avatar_url', identity.avatarUrl);
        tokenChanged = true;
        app.discord.clearCache();
      }
    }
    if (body.name !== undefined) set('name', body.name);
    if (body.presence !== undefined) set('presence', JSON.stringify(body.presence));
    if (body.autoRestart !== undefined) set('auto_restart', body.autoRestart ? 1 : 0);
    if (body.autoStart !== undefined) set('auto_start', body.autoStart ? 1 : 0);
    if (body.devGuildId !== undefined) set('dev_guild_id', body.devGuildId);

    if (sets.length) {
      set('updated_at', nowIso());
      db.prepare(`UPDATE bots SET ${sets.join(', ')} WHERE id = ?`).run(...vals, botId);
    }

    const sup = app.supervisor;
    if (tokenCleared) {
      await sup.stop(botId);
    } else if (tokenChanged && sup.isAlive(botId)) {
      await sup.restart(botId);
    } else if (body.presence !== undefined || body.devGuildId !== undefined) {
      sup.notifyChanged(botId);
    }
    return toBot(getOwnedBot(db, user.id, botId));
  });

  app.delete('/api/bots/:botId', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botIdParams, req.params);
    getOwnedBot(db, user.id, botId);
    await app.supervisor.stop(botId);
    app.supervisor.forget(botId);
    db.transaction(() => {
      db.prepare('DELETE FROM bot_kv WHERE bot_id = ?').run(botId);
      db.prepare('DELETE FROM bots WHERE id = ?').run(botId);
    })();
    return { ok: true };
  });
}
