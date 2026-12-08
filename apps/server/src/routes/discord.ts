import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth';
import { HttpError, parse } from '../errors';
import { getOwnedBot } from '../services/bots';
import { DiscordAuthError, DiscordUnavailableError } from '../services/discord';

const guildParams = z.object({ botId: z.string().min(1).max(64), guildId: z.string().regex(/^\d{1,22}$/, 'Invalid guild id') });
const botParams = z.object({ botId: z.string().min(1).max(64) });

export default async function discordRoutes(app: FastifyInstance) {
  /** Resolve the owned bot's decrypted token, or null when none is set. */
  function tokenFor(userId: string, botId: string): string | null {
    const bot = getOwnedBot(app.db, userId, botId);
    if (!bot.token_enc) return null;
    try {
      return app.box.decrypt(bot.token_enc);
    } catch {
      return null;
    }
  }

  async function proxy<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof DiscordAuthError || err instanceof DiscordUnavailableError) throw new HttpError(502, err.message);
      throw err;
    }
  }

  app.get('/api/bots/:botId/discord/guilds', async (req) => {
    const user = requireUser(req);
    const { botId } = parse(botParams, req.params);
    const token = tokenFor(user.id, botId);
    return token ? proxy(() => app.discord.guilds(token)) : [];
  });

  app.get('/api/bots/:botId/discord/guilds/:guildId/channels', async (req) => {
    const user = requireUser(req);
    const { botId, guildId } = parse(guildParams, req.params);
    const token = tokenFor(user.id, botId);
    return token ? proxy(() => app.discord.channels(token, guildId)) : [];
  });

  app.get('/api/bots/:botId/discord/guilds/:guildId/roles', async (req) => {
    const user = requireUser(req);
    const { botId, guildId } = parse(guildParams, req.params);
    const token = tokenFor(user.id, botId);
    return token ? proxy(() => app.discord.roles(token, guildId)) : [];
  });
}
