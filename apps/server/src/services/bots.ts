import type { Bot, BotPresence, BotStatus } from '@genius/shared';
import { parseJson, type DB } from '../db';
import { notFound } from '../errors';

export interface BotRow {
  id: string;
  user_id: string;
  name: string;
  token_enc: string | null;
  application_id: string | null;
  discord_username: string | null;
  avatar_url: string | null;
  status: BotStatus;
  status_message: string | null;
  presence: string;
  auto_restart: number;
  auto_start: number;
  dev_guild_id: string | null;
  started_at: string | null;
  created_at: string;
  updated_at: string;
  flow_count?: number;
}

export const DEFAULT_PRESENCE: BotPresence = { status: 'online', activityType: null, activityText: '' };

const SELECT_BOT = `SELECT b.*, (SELECT COUNT(*) FROM flows f WHERE f.bot_id = b.id) AS flow_count FROM bots b`;

export function toBot(row: BotRow): Bot {
  return {
    id: row.id,
    name: row.name,
    applicationId: row.application_id,
    discordUsername: row.discord_username,
    avatarUrl: row.avatar_url,
    hasToken: !!row.token_enc,
    status: row.status,
    statusMessage: row.status_message,
    presence: { ...DEFAULT_PRESENCE, ...parseJson<Partial<BotPresence>>(row.presence, {}) },
    autoRestart: !!row.auto_restart,
    autoStart: !!row.auto_start,
    devGuildId: row.dev_guild_id,
    flowCount: row.flow_count ?? 0,
    startedAt: row.started_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getBotRow(db: DB, botId: string): BotRow | undefined {
  return db.prepare(`${SELECT_BOT} WHERE b.id = ?`).get(botId) as BotRow | undefined;
}

/** Bot owned by the user, or 404 (never reveals other users' bots). */
export function getOwnedBot(db: DB, userId: string, botId: string): BotRow {
  const row = db.prepare(`${SELECT_BOT} WHERE b.id = ? AND b.user_id = ?`).get(botId, userId) as BotRow | undefined;
  if (!row) throw notFound('Bot');
  return row;
}

export function listBots(db: DB, userId: string): BotRow[] {
  return db.prepare(`${SELECT_BOT} WHERE b.user_id = ? ORDER BY b.created_at ASC`).all(userId) as BotRow[];
}
