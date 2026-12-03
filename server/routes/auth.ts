import type { FastifyInstance } from 'fastify';
import { hashPassword, validatePassword, verifyPassword } from '../auth/password.ts';
import {
  LoginLimiter,
  SESSION_COOKIE,
  createSession,
  destroySession,
  destroyUserSessions,
  requireUser,
  setSessionCookie,
} from '../auth/session.ts';
import { HttpError, type AppContext } from '../types.ts';

// Constant work for unknown users so login timing does not reveal valid usernames.
let dummyHash: Promise<string> | null = null;

export async function authRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx;
  const limiter = new LoginLimiter();
  dummyHash ??= hashPassword('not-a-real-password');

  app.post<{ Body: { username: string; password: string } }>(
    '/api/auth/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['username', 'password'],
          properties: {
            username: { type: 'string', minLength: 1, maxLength: 100 },
            password: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
      },
    },
    async (req, reply) => {
      const { username, password } = req.body;
      const key = `${req.ip}|${username.toLowerCase()}`;
      if (!limiter.check(key)) throw new HttpError(429, 'Za dużo prób logowania. Spróbuj za kilka minut.');

      const user = db.get<{ id: number; username: string; role: string; password_hash: string; disabled: number }>(
        'SELECT id, username, role, password_hash, disabled FROM users WHERE username = ?',
        username,
      );
      const ok = await verifyPassword(password, user?.password_hash ?? (await dummyHash!));
      if (!user || !ok || user.disabled) {
        limiter.fail(key);
        throw new HttpError(401, 'Nieprawidłowy login lub hasło');
      }
      limiter.reset(key);
      const token = createSession(db, user.id, ctx.config.sessionDays);
      setSessionCookie(ctx, req, reply, token);
      return { user: { id: user.id, username: user.username, role: user.role } };
    },
  );

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) destroySession(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireUser }, async (req) => ({ user: req.user }));

  app.post<{ Body: { currentPassword: string; newPassword: string } }>(
    '/api/auth/password',
    {
      preHandler: requireUser,
      schema: {
        body: {
          type: 'object',
          required: ['currentPassword', 'newPassword'],
          properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string' } },
        },
      },
    },
    async (req) => {
      const user = req.user!;
      const row = db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', user.id);
      if (!row || !(await verifyPassword(req.body.currentPassword, row.password_hash))) {
        throw new HttpError(400, 'Obecne hasło jest nieprawidłowe');
      }
      const err = validatePassword(req.body.newPassword);
      if (err) throw new HttpError(400, err);
      db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(req.body.newPassword), user.id);
      destroyUserSessions(db, user.id, req.cookies[SESSION_COOKIE]);
      return { ok: true };
    },
  );
}
