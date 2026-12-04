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

// Avoid hitting the DB on every request for the same token: tiny TTL cache.
// Every code path that deletes sessions must also drop them from here, or a revoked
// token keeps working until its cache entry expires.
interface CacheEntry {
  user: SessionUser;
  checkedAt: number;
}
const sessionCache = new Map<string, CacheEntry>();
const CACHE_TTL = 30_000;

export function destroySession(db: Db, token: string): void {
  const hash = hashToken(token);
  db.run('DELETE FROM sessions WHERE token_hash = ?', hash);
  sessionCache.delete(hash);
}

export function destroyUserSessions(db: Db, userId: number, exceptToken?: string): void {
  const keep = exceptToken ? hashToken(exceptToken) : null;
  if (keep) {
    db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', userId, keep);
  } else {
    db.run('DELETE FROM sessions WHERE user_id = ?', userId);
  }
  for (const [hash, entry] of sessionCache) {
    if (entry.user.id === userId && hash !== keep) sessionCache.delete(hash);
  }
}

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

/**
 * True when the client reached us over HTTPS. Besides the trusted-proxy protocol, an
 * `X-Forwarded-Proto: https` header is honoured even from untrusted peers: it can only make
 * the cookie stricter (Secure), so a spoofed value hurts nobody but the spoofer.
 */
function isHttps(req: FastifyRequest): boolean {
  if (req.protocol === 'https') return true;
  const fwd = req.headers['x-forwarded-proto'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim().toLowerCase();
  return first === 'https';
}

export function setSessionCookie(ctx: AppContext, req: FastifyRequest, reply: FastifyReply, token: string) {
  const secure = ctx.config.cookieSecure === 'auto' ? isHttps(req) : ctx.config.cookieSecure;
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

/**
 * Fixed-window failure counter (in memory) used to throttle password guessing.
 * Expired entries are pruned and, past `capacity`, the oldest are evicted one by one — the map
 * is never wiped wholesale, so flooding it with junk keys cannot reset someone else's counter.
 */
export class RateLimiter {
  private attempts = new Map<string, { count: number; first: number }>();
  private readonly max: number;
  private readonly windowMs: number;
  private readonly capacity: number;

  constructor(max: number, windowMs = 15 * 60_000, capacity = 50_000) {
    this.max = max;
    this.windowMs = windowMs;
    this.capacity = capacity;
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
    if (a && now - a.first <= this.windowMs) {
      a.count++;
      return;
    }
    // Re-insert so the map's insertion order stays "oldest window first".
    this.attempts.delete(key);
    this.attempts.set(key, { count: 1, first: now });
    if (this.attempts.size > this.capacity) this.prune(now);
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }

  get size(): number {
    return this.attempts.size;
  }

  private prune(now: number): void {
    for (const [key, a] of this.attempts) {
      if (now - a.first > this.windowMs) this.attempts.delete(key);
    }
    for (const key of this.attempts.keys()) {
      if (this.attempts.size <= this.capacity) break;
      this.attempts.delete(key);
    }
  }
}

/**
 * Login throttling on three levels: one client guessing one account, one client spraying
 * many accounts, and many clients (or a spoofed client address) hammering one account.
 */
export class LoginLimiter {
  private readonly perClientUser = new RateLimiter(8);
  private readonly perClient = new RateLimiter(30);
  private readonly perUser = new RateLimiter(50);

  private keys(ip: string, username: string) {
    const user = username.toLowerCase();
    return { clientUser: `${ip}|${user}`, client: ip, user };
  }

  check(ip: string, username: string): boolean {
    const k = this.keys(ip, username);
    return this.perClientUser.check(k.clientUser) && this.perClient.check(k.client) && this.perUser.check(k.user);
  }

  fail(ip: string, username: string): void {
    const k = this.keys(ip, username);
    this.perClientUser.fail(k.clientUser);
    this.perClient.fail(k.client);
    this.perUser.fail(k.user);
  }

  /** After a successful login only the client+account counter is cleared; the wider ones keep counting. */
  succeed(ip: string, username: string): void {
    this.perClientUser.reset(this.keys(ip, username).clientUser);
  }
}
