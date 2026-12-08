import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { deriveJwtKey } from './crypto';
import { unauthorized } from './errors';
import { getUserById, type UserRow } from './services/users';

export const SESSION_COOKIE = 'genius_session';
const SESSION_TTL_S = 30 * 24 * 60 * 60;

export function setupAuth(app: FastifyInstance): void {
  const key = deriveJwtKey(app.config.secret);

  app.decorateRequest('user', null);
  app.decorate('signSession', (userId: string) => jwt.sign({ sub: userId }, key, { expiresIn: SESSION_TTL_S, algorithm: 'HS256' }));

  app.addHook('onRequest', async (req) => {
    req.user = null;
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) return;
    try {
      const payload = jwt.verify(token, key, { algorithms: ['HS256'] });
      const sub = typeof payload === 'object' ? payload.sub : undefined;
      if (sub) req.user = getUserById(app.db, sub) ?? null;
    } catch {
      /* invalid/expired cookie → anonymous */
    }
  });
}

declare module 'fastify' {
  interface FastifyInstance {
    signSession(userId: string): string;
  }
}

export function setSessionCookie(app: FastifyInstance, reply: FastifyReply, userId: string): void {
  reply.setCookie(SESSION_COOKIE, app.signSession(userId), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: app.config.cookieSecure,
    maxAge: SESSION_TTL_S,
  });
}

export function clearSessionCookie(app: FastifyInstance, reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure: app.config.cookieSecure });
}

/** Returns the signed-in user or throws 401. */
export function requireUser(req: FastifyRequest): UserRow {
  if (!req.user || req.user.is_system) throw unauthorized();
  return req.user;
}
