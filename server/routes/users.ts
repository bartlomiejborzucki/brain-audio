import type { FastifyInstance } from 'fastify';
import { hashPassword, validatePassword, validateUsername } from '../auth/password.ts';
import { destroyUserSessions, invalidateSessionCache, requireAdmin } from '../auth/session.ts';
import { HttpError, badRequest, notFound, type AppContext } from '../types.ts';

interface UserRow {
  id: number;
  username: string;
  role: 'admin' | 'user';
  disabled: number;
  created_at: number;
  last_seen: number | null;
  plays: number;
}

export async function userRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx;
  app.addHook('preHandler', requireAdmin);

  const countActiveAdmins = () =>
    db.get<{ n: number }>("SELECT count(*) AS n FROM users WHERE role = 'admin' AND disabled = 0")!.n;

  const serialize = (u: UserRow) => ({
    id: u.id,
    username: u.username,
    role: u.role,
    disabled: !!u.disabled,
    createdAt: u.created_at,
    lastSeen: u.last_seen,
    plays: u.plays,
  });

  app.get('/api/admin/users', async () => {
    const rows = db.all<UserRow>(
      `SELECT u.id, u.username, u.role, u.disabled, u.created_at,
              (SELECT max(played_at) FROM plays p WHERE p.user_id = u.id) AS last_seen,
              (SELECT count(*) FROM plays p WHERE p.user_id = u.id) AS plays
         FROM users u ORDER BY u.username COLLATE NOCASE`,
    );
    return { users: rows.map(serialize) };
  });

  app.post<{ Body: { username: string; password: string; role?: 'admin' | 'user' } }>(
    '/api/admin/users',
    {
      schema: {
        body: {
          type: 'object',
          required: ['username', 'password'],
          properties: {
            username: { type: 'string' },
            password: { type: 'string' },
            role: { type: 'string', enum: ['admin', 'user'] },
          },
        },
      },
    },
    async (req, reply) => {
      const { username, password, role = 'user' } = req.body;
      const err = validateUsername(username) ?? validatePassword(password);
      if (err) throw badRequest(err);
      if (db.get('SELECT 1 FROM users WHERE username = ?', username)) {
        throw new HttpError(409, 'Użytkownik o tej nazwie już istnieje');
      }
      const hash = await hashPassword(password);
      const res = db.run(
        'INSERT INTO users (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)',
        username,
        hash,
        role,
        Date.now(),
      );
      reply.code(201);
      return { id: Number(res.lastInsertRowid) };
    },
  );

  app.patch<{
    Params: { id: string };
    Body: { username?: string; password?: string; role?: 'admin' | 'user'; disabled?: boolean };
  }>(
    '/api/admin/users/:id',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            username: { type: 'string' },
            password: { type: 'string' },
            role: { type: 'string', enum: ['admin', 'user'] },
            disabled: { type: 'boolean' },
          },
        },
      },
    },
    async (req) => {
      const id = Number(req.params.id);
      const user = db.get<{ id: number; role: string; disabled: number }>(
        'SELECT id, role, disabled FROM users WHERE id = ?',
        id,
      );
      if (!user) throw notFound('Nie ma takiego użytkownika');
      const { username, password, role, disabled } = req.body;
      const self = req.user!.id === id;

      const losesAdmin =
        user.role === 'admin' && !user.disabled && ((role && role !== 'admin') || disabled === true);
      if (losesAdmin && countActiveAdmins() <= 1) throw badRequest('Nie można odebrać uprawnień ostatniemu administratorowi');
      if (self && disabled === true) throw badRequest('Nie możesz zablokować własnego konta');

      if (username !== undefined) {
        const err = validateUsername(username);
        if (err) throw badRequest(err);
        if (db.get('SELECT 1 FROM users WHERE username = ? AND id <> ?', username, id)) {
          throw new HttpError(409, 'Użytkownik o tej nazwie już istnieje');
        }
      }
      if (password !== undefined) {
        const err = validatePassword(password);
        if (err) throw badRequest(err);
      }
      const hash = password !== undefined ? await hashPassword(password) : null;

      db.tx(() => {
        if (username !== undefined) db.run('UPDATE users SET username = ? WHERE id = ?', username, id);
        if (role !== undefined) db.run('UPDATE users SET role = ? WHERE id = ?', role, id);
        if (disabled !== undefined) db.run('UPDATE users SET disabled = ? WHERE id = ?', disabled ? 1 : 0, id);
        if (hash) db.run('UPDATE users SET password_hash = ? WHERE id = ?', hash, id);
        if (disabled === true || (hash && !self)) destroyUserSessions(db, id);
      });
      invalidateSessionCache();
      return { ok: true };
    },
  );

  app.delete<{ Params: { id: string } }>('/api/admin/users/:id', async (req) => {
    const id = Number(req.params.id);
    if (req.user!.id === id) throw badRequest('Nie możesz usunąć własnego konta');
    const user = db.get<{ role: string; disabled: number }>('SELECT role, disabled FROM users WHERE id = ?', id);
    if (!user) throw notFound('Nie ma takiego użytkownika');
    if (user.role === 'admin' && !user.disabled && countActiveAdmins() <= 1) {
      throw badRequest('Nie można usunąć ostatniego administratora');
    }
    db.run('DELETE FROM users WHERE id = ?', id);
    invalidateSessionCache();
    return { ok: true };
  });
}

export async function ensureAdmin(ctx: AppContext, log: { info: (m: string) => void; warn: (m: string) => void }) {
  const { db, config } = ctx;
  const count = db.get<{ n: number }>('SELECT count(*) AS n FROM users')!.n;
  if (count > 0) return;
  if (!config.adminPassword) {
    log.warn('Brak użytkowników i nie ustawiono ADMIN_PASSWORD — ustaw zmienną, aby utworzyć pierwszego administratora.');
    return;
  }
  const err = validateUsername(config.adminUsername) ?? validatePassword(config.adminPassword);
  if (err) {
    log.warn(`Nie utworzono administratora (ADMIN_USERNAME / ADMIN_PASSWORD): ${err}`);
    return;
  }
  db.run(
    "INSERT INTO users (username, password_hash, role, created_at) VALUES (?, ?, 'admin', ?)",
    config.adminUsername,
    await hashPassword(config.adminPassword),
    Date.now(),
  );
  log.info(
    `Utworzono administratora "${config.adminUsername}". Zmienną ADMIN_PASSWORD można już usunąć z konfiguracji kontenera.`,
  );
}
