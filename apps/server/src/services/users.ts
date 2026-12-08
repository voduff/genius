import type { User } from '@genius/shared';
import type { DB } from '../db';

export interface UserRow {
  id: string;
  email: string;
  username: string;
  password_hash: string | null;
  avatar_url: string | null;
  is_system: number;
  created_at: string;
  updated_at: string;
}

export function toUser(row: UserRow): User {
  return { id: row.id, email: row.email, username: row.username, avatarUrl: row.avatar_url, createdAt: row.created_at };
}

export function getUserById(db: DB, id: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}
