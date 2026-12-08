import type { DB } from './db';
import type { Config } from './config';
import type { SecretBox } from './crypto';
import type { DiscordApi } from './services/discord';
import type { Supervisor } from './hosting/supervisor';
import type { UserRow } from './services/users';

declare module 'fastify' {
  interface FastifyInstance {
    db: DB;
    config: Config;
    box: SecretBox;
    discord: DiscordApi;
    supervisor: Supervisor;
  }
  interface FastifyRequest {
    /** Signed-in user, resolved from the session cookie (null when anonymous). */
    user: UserRow | null;
  }
}

export {};
