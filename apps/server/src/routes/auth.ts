import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { clearSessionCookie, requireUser, setSessionCookie } from '../auth';
import { nowIso } from '../db';
import { badRequest, conflict, HttpError, parse } from '../errors';
import { getUserById, toUser, type UserRow } from '../services/users';

const username = z
  .string()
  .trim()
  .min(3, 'Must be at least 3 characters')
  .max(32, 'Must be at most 32 characters')
  .regex(/^[a-zA-Z0-9_.-]+$/, 'Only letters, numbers, dots, dashes and underscores');
const password = z.string().min(8, 'Must be at least 8 characters').max(200, 'Too long');

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email').max(254),
  username,
  password,
});
const loginSchema = z.object({ email: z.string().trim().toLowerCase().min(1, 'Required'), password: z.string().min(1, 'Required') });
const updateMeSchema = z.object({
  username: username.optional(),
  avatarUrl: z.string().trim().url('Must be a URL').max(2000).nullable().optional().or(z.literal('').transform(() => null)),
  currentPassword: z.string().max(200).optional(),
  newPassword: password.optional(),
});

// Equalize timing between unknown-email and wrong-password logins.
const DUMMY_HASH = bcrypt.hashSync('genius-timing-dummy', 10);

export default async function authRoutes(app: FastifyInstance) {
  const rateLimit = { rateLimit: { max: app.config.authRateLimit, timeWindow: '1 minute' } };

  app.post('/api/auth/register', { config: rateLimit }, async (req, reply) => {
    const body = parse(registerSchema, req.body);
    const db = app.db;
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(body.email)) {
      throw conflict('An account with this email already exists', { email: 'Already registered' });
    }
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(body.username)) {
      throw conflict('This username is taken', { username: 'Already taken' });
    }
    const id = nanoid(16);
    const now = nowIso();
    const hash = await bcrypt.hash(body.password, 10);
    db.prepare('INSERT INTO users (id, email, username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      body.email,
      body.username,
      hash,
      now,
      now,
    );
    setSessionCookie(app, reply, id);
    reply.code(201);
    return { user: toUser(getUserById(db, id)!) };
  });

  app.post('/api/auth/login', { config: rateLimit }, async (req, reply) => {
    const body = parse(loginSchema, req.body);
    const row = app.db.prepare('SELECT * FROM users WHERE email = ? AND is_system = 0').get(body.email) as UserRow | undefined;
    const ok = await bcrypt.compare(body.password, row?.password_hash ?? DUMMY_HASH);
    if (!row || !row.password_hash || !ok) throw new HttpError(401, 'Invalid email or password');
    setSessionCookie(app, reply, row.id);
    return { user: toUser(row) };
  });

  app.post('/api/auth/logout', async (_req, reply) => {
    clearSessionCookie(app, reply);
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => ({ user: toUser(requireUser(req)) }));

  app.patch('/api/auth/me', { config: rateLimit }, async (req) => {
    const user = requireUser(req);
    const body = parse(updateMeSchema, req.body);
    const db = app.db;
    const sets: string[] = [];
    const vals: unknown[] = [];

    if (body.username !== undefined && body.username.toLowerCase() !== user.username.toLowerCase()) {
      if (db.prepare('SELECT 1 FROM users WHERE username = ? AND id != ?').get(body.username, user.id)) {
        throw conflict('This username is taken', { username: 'Already taken' });
      }
    }
    if (body.username !== undefined) {
      sets.push('username = ?');
      vals.push(body.username);
    }
    if (body.avatarUrl !== undefined) {
      sets.push('avatar_url = ?');
      vals.push(body.avatarUrl);
    }
    if (body.newPassword !== undefined) {
      if (!body.currentPassword) throw badRequest('Enter your current password', { currentPassword: 'Required to change password' });
      const ok = user.password_hash ? await bcrypt.compare(body.currentPassword, user.password_hash) : false;
      if (!ok) throw badRequest('Current password is incorrect', { currentPassword: 'Incorrect password' });
      sets.push('password_hash = ?');
      vals.push(await bcrypt.hash(body.newPassword, 10));
    }
    if (sets.length) {
      sets.push('updated_at = ?');
      vals.push(nowIso());
      db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...vals, user.id);
    }
    return { user: toUser(getUserById(db, user.id)!) };
  });
}
