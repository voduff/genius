import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Monorepo root (apps/server/src → ../../..). */
export const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)));

export interface Config {
  port: number;
  host: string;
  production: boolean;
  /** Directory holding genius.db and secret.key. */
  dataDir: string;
  dbPath: string;
  /** Master secret (JWT signing + token encryption key derivation). */
  secret: string;
  allowPrivateHttp: boolean;
  /** Override for the worker entry file (tests use a fake worker). */
  workerEntry: string | null;
  /** Built web app (served in production when present). */
  webDist: string;
  /** Secure flag on the session cookie (default: production). Override with GENIUS_COOKIE_SECURE=0 for plain-HTTP LAN deploys. */
  cookieSecure: boolean;
  /** Max auth attempts per IP per minute. */
  authRateLimit: number;
}

function truthy(v: string | undefined): boolean {
  return v !== undefined && ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

/** Reads GENIUS_SECRET, or loads/generates `<dataDir>/secret.key`. */
function resolveSecret(dataDir: string, envSecret: string | undefined): string {
  if (envSecret && envSecret.trim()) return envSecret.trim();
  const file = path.join(dataDir, 'secret.key');
  if (existsSync(file)) {
    const s = readFileSync(file, 'utf8').trim();
    if (s) return s;
  }
  const s = randomBytes(32).toString('hex');
  writeFileSync(file, s + '\n', { mode: 0o600 });
  return s;
}

export function loadConfig(overrides: Partial<Config> = {}, env: NodeJS.ProcessEnv = process.env): Config {
  const production = overrides.production ?? env.NODE_ENV === 'production';
  const dataDir = path.resolve(overrides.dataDir ?? env.GENIUS_DATA_DIR ?? path.join(REPO_ROOT, 'data'));
  mkdirSync(dataDir, { recursive: true });
  const secret = overrides.secret ?? resolveSecret(dataDir, env.GENIUS_SECRET);
  return {
    port: overrides.port ?? (Number(env.PORT) || 3001),
    host: overrides.host ?? env.HOST ?? (production ? '0.0.0.0' : 'localhost'),
    production,
    dataDir,
    dbPath: overrides.dbPath ?? path.join(dataDir, 'genius.db'),
    secret,
    allowPrivateHttp: overrides.allowPrivateHttp ?? truthy(env.GENIUS_ALLOW_PRIVATE_HTTP),
    workerEntry: overrides.workerEntry !== undefined ? overrides.workerEntry : env.GENIUS_WORKER_ENTRY || null,
    webDist: overrides.webDist ?? path.join(REPO_ROOT, 'apps/web/dist'),
    cookieSecure: overrides.cookieSecure ?? (env.GENIUS_COOKIE_SECURE !== undefined ? truthy(env.GENIUS_COOKIE_SECURE) : production),
    authRateLimit: overrides.authRateLimit ?? (Number(env.GENIUS_AUTH_RATE_LIMIT) || 20),
  };
}
