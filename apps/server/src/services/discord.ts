import { createHash } from 'node:crypto';
import type { DiscordChannelLite, DiscordGuildLite, DiscordRoleLite } from '@genius/shared';

const API = 'https://discord.com/api/v10';
const CACHE_TTL_MS = 30_000;
const TIMEOUT_MS = 10_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Token rejected by Discord (401/403). */
export class DiscordAuthError extends Error {}
/** Discord unreachable or returned an unexpected error. */
export class DiscordUnavailableError extends Error {}

export interface BotIdentity {
  applicationId: string;
  username: string;
  avatarUrl: string | null;
}

/** discord.js ChannelType enum names by numeric value. */
const CHANNEL_TYPES: Record<number, string> = {
  0: 'GuildText',
  1: 'DM',
  2: 'GuildVoice',
  3: 'GroupDM',
  4: 'GuildCategory',
  5: 'GuildAnnouncement',
  10: 'AnnouncementThread',
  11: 'PublicThread',
  12: 'PrivateThread',
  13: 'GuildStageVoice',
  14: 'GuildDirectory',
  15: 'GuildForum',
  16: 'GuildMedia',
};

export function avatarUrlFor(userId: string, avatar: string | null | undefined): string | null {
  if (!avatar) return null;
  const ext = avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${userId}/${avatar}.${ext}`;
}

/**
 * Thin Discord REST client used by the API (token validation + editor pickers).
 * `fetch` is injectable so tests can stub Discord.
 */
export class DiscordApi {
  private cache = new Map<string, { exp: number; data: unknown }>();

  constructor(private fetchImpl?: FetchLike) {}

  private async request<T>(token: string, path: string): Promise<T> {
    const doFetch = this.fetchImpl ?? ((i: string, init?: RequestInit) => globalThis.fetch(i, init));
    let res: Response;
    try {
      res = await doFetch(`${API}${path}`, {
        headers: { Authorization: `Bot ${token}`, 'User-Agent': 'DiscordBot (https://github.com/genius, 0.1)' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new DiscordUnavailableError(`Could not reach Discord (${(err as Error).message || 'network error'}). Check your connection and try again.`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new DiscordAuthError(res.status === 401 ? 'Discord rejected this bot token.' : 'The bot is not allowed to access this resource.');
    }
    if (!res.ok) {
      throw new DiscordUnavailableError(`Discord returned HTTP ${res.status}. Try again in a moment.`);
    }
    return (await res.json()) as T;
  }

  private async cached<T>(token: string, path: string, map: (raw: any) => T): Promise<T> {
    const key = `${createHash('sha256').update(token).digest('hex').slice(0, 16)}:${path}`;
    const hit = this.cache.get(key);
    if (hit && hit.exp > Date.now()) return hit.data as T;
    const data = map(await this.request<any>(token, path));
    this.cache.set(key, { exp: Date.now() + CACHE_TTL_MS, data });
    if (this.cache.size > 500) {
      const now = Date.now();
      for (const [k, v] of this.cache) if (v.exp <= now) this.cache.delete(k);
    }
    return data;
  }

  /** Validates a bot token; throws DiscordAuthError / DiscordUnavailableError. */
  async validateToken(token: string): Promise<BotIdentity> {
    const me = await this.request<{ id: string; username: string; avatar: string | null; bot?: boolean }>(token, '/users/@me');
    let applicationId = me.id;
    try {
      const appInfo = await this.request<{ id: string }>(token, '/applications/@me');
      if (appInfo?.id) applicationId = appInfo.id;
    } catch (err) {
      if (err instanceof DiscordAuthError) throw err;
      // Application id equals the bot user id for modern apps; tolerate a transient failure here.
    }
    return { applicationId, username: me.username, avatarUrl: avatarUrlFor(me.id, me.avatar) };
  }

  guilds(token: string): Promise<DiscordGuildLite[]> {
    return this.cached(token, '/users/@me/guilds', (raw: any[]) =>
      raw.map((g) => ({
        id: g.id,
        name: g.name,
        iconUrl: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png` : null,
      })),
    );
  }

  channels(token: string, guildId: string): Promise<DiscordChannelLite[]> {
    return this.cached(token, `/guilds/${encodeURIComponent(guildId)}/channels`, (raw: any[]) =>
      raw
        .map((c) => ({
          id: c.id,
          name: c.name ?? '',
          type: CHANNEL_TYPES[c.type] ?? String(c.type),
          parentId: c.parent_id ?? null,
          position: c.position ?? 0,
        }))
        .sort((a, b) => a.position - b.position),
    );
  }

  roles(token: string, guildId: string): Promise<DiscordRoleLite[]> {
    return this.cached(token, `/guilds/${encodeURIComponent(guildId)}/roles`, (raw: any[]) =>
      raw
        .filter((r) => r.id !== guildId) // drop @everyone
        .map((r) => ({
          id: r.id,
          name: r.name,
          color: r.color ? `#${Number(r.color).toString(16).padStart(6, '0')}` : '#99aab5',
          position: r.position ?? 0,
          managed: !!r.managed,
        }))
        .sort((a, b) => b.position - a.position),
    );
  }

  /** Drop cached lookups (e.g. after a token change). */
  clearCache(): void {
    this.cache.clear();
  }
}
