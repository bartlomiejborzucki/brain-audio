import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db/db.ts';
import { HttpError, type AppContext, type SessionUser } from '../types.ts';

export const SESSION_COOKIE = 'ba_session';
const DAY = 86_400_000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSession(db: Db, userId: number, days: number): string {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  db.run(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    hashToken(token),
    userId,
    now,
    now + days * DAY,
  );
  return token;
}

export function destroySession(db: Db, token: string): void {
  db.run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
}

export function destroyUserSessions(db: Db, userId: number, exceptToken?: string): void {
  if (exceptToken) {
    db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', userId, hashToken(exceptToken));
  } else {
    db.run('DELETE FROM sessions WHERE user_id = ?', userId);
  }
}

// Avoid hitting the DB on every request for the same token: tiny TTL cache.
interface CacheEntry {
  user: SessionUser;
  checkedAt: number;
}
const sessionCache = new Map<string, CacheEntry>();
const CACHE_TTL = 30_000;

export function invalidateSessionCache(): void {
  sessionCache.clear();
}

export function lookupSession(db: Db, token: string, days: number): SessionUser | null {
  const now = Date.now();
  const hash = hashToken(token);
  const cached = sessionCache.get(hash);
  if (cached && now - cached.checkedAt < CACHE_TTL) return cached.user;

  const row = db.get<{ id: number; username: string; role: 'admin' | 'user'; expires_at: number }>(
    `SELECT u.id, u.username, u.role, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND u.disabled = 0`,
    hash,
  );
  if (!row || row.expires_at < now) {
    sessionCache.delete(hash);
    if (row) db.run('DELETE FROM sessions WHERE token_hash = ?', hash);
    return null;
  }
  // Sliding expiration: extend when less than half of the lifetime remains.
  if (row.expires_at - now < (days * DAY) / 2) {
    db.run('UPDATE sessions SET expires_at = ? WHERE token_hash = ?', now + days * DAY, hash);
  }
  const user: SessionUser = { id: row.id, username: row.username, role: row.role };
  if (sessionCache.size > 5000) sessionCache.clear();
  sessionCache.set(hash, { user, checkedAt: now });
  return user;
}

export function pruneSessions(db: Db): void {
  db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
}

export function setSessionCookie(ctx: AppContext, req: FastifyRequest, reply: FastifyReply, token: string) {
  const secure = ctx.config.cookieSecure === 'auto' ? req.protocol === 'https' : ctx.config.cookieSecure;
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: ctx.config.sessionDays * 86_400,
  });
}

export function registerAuthHooks(app: FastifyInstance, ctx: AppContext) {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    req.user = token ? lookupSession(ctx.db, token, ctx.config.sessionDays) : null;
  });
}

export async function requireUser(req: FastifyRequest): Promise<void> {
  if (!req.user) throw new HttpError(401, 'Wymagane logowanie');
}

export async function requireAdmin(req: FastifyRequest): Promise<void> {
  if (!req.user) throw new HttpError(401, 'Wymagane logowanie');
  if (req.user.role !== 'admin') throw new HttpError(403, 'Brak uprawnień');
}

/** Simple in-memory brute-force guard for the login endpoint. */
export class LoginLimiter {
  private attempts = new Map<string, { count: number; first: number }>();
  private readonly max: number;
  private readonly windowMs: number;

  constructor(max = 8, windowMs = 15 * 60_000) {
    this.max = max;
    this.windowMs = windowMs;
  }

  check(key: string): boolean {
    const a = this.attempts.get(key);
    if (!a) return true;
    if (Date.now() - a.first > this.windowMs) {
      this.attempts.delete(key);
      return true;
    }
    return a.count < this.max;
  }

  fail(key: string): void {
    const now = Date.now();
    const a = this.attempts.get(key);
    if (!a || now - a.first > this.windowMs) this.attempts.set(key, { count: 1, first: now });
    else a.count++;
    if (this.attempts.size > 10_000) this.attempts.clear();
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}
