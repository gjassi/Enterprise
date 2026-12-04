import { randomBytes } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { hash, verify } from '@node-rs/argon2';
import { db } from './db/client.js';
import { sessions, users } from './db/schema.js';

const SESSION_DAYS = 30;
export const SESSION_COOKIE = 'enterprise_sid';

export async function signup(email: string, password: string) {
  email = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new AuthError('Enter a valid email address.');
  if (password.length < 8) throw new AuthError('Passwords need at least 8 characters.');
  const [existing] = await db.select().from(users).where(eq(users.email, email));
  if (existing) throw new AuthError('An account with that email already exists.');
  const [u] = await db.insert(users).values({ email, passwordHash: await hash(password) }).returning();
  return createSession(u!.id);
}

export async function login(email: string, password: string) {
  const [u] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  if (!u || !(await verify(u.passwordHash, password))) throw new AuthError('Email or password is incorrect.');
  return createSession(u.id);
}

async function createSession(userId: number) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({ token, userId, expiresAt });
  return { token, expiresAt };
}

export async function userFromToken(token: string | undefined): Promise<number | null> {
  if (!token) return null;
  const [s] = await db.select().from(sessions).where(and(eq(sessions.token, token), gt(sessions.expiresAt, new Date())));
  return s?.userId ?? null;
}

export async function logout(token: string | undefined) {
  if (token) await db.delete(sessions).where(eq(sessions.token, token));
}

export class AuthError extends Error {}
