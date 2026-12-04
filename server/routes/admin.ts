import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import { requireAdmin, requireUser } from '../auth/session.ts';
import { isIcon } from '../icons.ts';
import { refreshFts } from '../search.ts';
import { HttpError, badRequest, notFound, type AppContext } from '../types.ts';
import { dirRange, isIgnoredName, normalizeRel, realPathInRoot, resolveInRoot } from '../util/paths.ts';
import type { LibraryCache } from './library.ts';
import { sendFile } from './stream.ts';

const UPLOAD_RE = /^[a-f0-9]{32}\.(jpg|png|webp|avif)$/;
const UPLOAD_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

function sniffImage(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (buf.length >= 12 && buf.toString('latin1', 4, 8) === 'ftyp' && /avi[fs]/.test(buf.toString('latin1', 8, 12))) return 'avif';
  return null;
}

interface VisualBody {
  name?: string;
  description?: string | null;
  icon?: string | null;
  gradient?: string | null;
  bgImage?: string | null;
}

const visualProps = {
  name: { type: 'string', minLength: 1, maxLength: 60 },
  description: { anyOf: [{ type: 'string', maxLength: 300 }, { type: 'null' }] },
  icon: { anyOf: [{ type: 'string', maxLength: 60 }, { type: 'null' }] },
  gradient: { anyOf: [{ type: 'string', pattern: '^[a-z0-9-]{1,32}$' }, { type: 'null' }] },
  bgImage: { anyOf: [{ type: 'string', pattern: '^/uploads/[a-f0-9]{32}\\.(jpg|png|webp|avif)$' }, { type: 'null' }] },
} as const;

export async function adminRoutes(app: FastifyInstance, ctx: AppContext & { library: LibraryCache }) {
  const { db, config, scanner, backups, library } = ctx;
  const uploadsDir = path.join(config.configDir, 'uploads');

  const checkVisual = (b: VisualBody) => {
    if (b.icon && !isIcon(b.icon)) throw badRequest('Nieznana ikona');
    if (b.name !== undefined && !b.name.trim()) throw badRequest('Nazwa jest wymagana');
  };

  /** Removes uploaded images no longer referenced (older than 1h, so fresh uploads survive until saved). */
  async function cleanupUploads() {
    let files: string[];
    try {
      files = await fsp.readdir(uploadsDir);
    } catch {
      return;
    }
    const used = new Set(
      db
        .all<{ bg: string }>('SELECT bg_image AS bg FROM groups WHERE bg_image IS NOT NULL UNION SELECT bg_image FROM lists WHERE bg_image IS NOT NULL')
        .map((r) => path.basename(r.bg)),
    );
    for (const f of files) {
      if (!UPLOAD_RE.test(f) || used.has(f)) continue;
      const st = await fsp.stat(path.join(uploadsDir, f)).catch(() => null);
      if (st && Date.now() - st.mtimeMs > 3_600_000) await fsp.rm(path.join(uploadsDir, f), { force: true });
    }
  }

  // Uploaded backgrounds are visible to every signed-in user.
  app.get<{ Params: { name: string } }>('/uploads/:name', { preHandler: requireUser }, async (req, reply) => {
    const { name } = req.params;
    if (!UPLOAD_RE.test(name)) throw notFound();
    const ext = name.split('.').pop()!;
    return sendFile(req, reply, path.join(uploadsDir, name), UPLOAD_MIME[ext], 'private, max-age=31536000, immutable');
  });

  await app.register(async (admin) => {
    admin.addHook('preHandler', requireAdmin);

    // ---- Groups ----
    admin.post<{ Body: VisualBody & { name: string } }>(
      '/api/admin/groups',
      { schema: { body: { type: 'object', required: ['name'], properties: visualProps } } },
      async (req, reply) => {
        checkVisual(req.body);
        const { name, icon = null, gradient = null, bgImage = null } = req.body;
        const sort = db.get<{ s: number }>('SELECT coalesce(max(sort), -1) + 1 AS s FROM groups')!.s;
        const res = db.run(
          'INSERT INTO groups (name, icon, gradient, bg_image, sort) VALUES (?, ?, ?, ?, ?)',
          name.trim(),
          icon,
          gradient,
          bgImage,
          sort,
        );
        library.invalidate();
        reply.code(201);
        return { id: Number(res.lastInsertRowid) };
      },
    );

    admin.patch<{ Params: { id: string }; Body: VisualBody }>(
      '/api/admin/groups/:id',
      { schema: { body: { type: 'object', properties: visualProps } } },
      async (req) => {
        const id = Number(req.params.id);
        if (!db.get('SELECT 1 FROM groups WHERE id = ?', id)) throw notFound('Nie ma takiej grupy');
        checkVisual(req.body);
        const b = req.body;
        db.tx(() => {
          if (b.name !== undefined) db.run('UPDATE groups SET name = ? WHERE id = ?', b.name.trim(), id);
          if (b.icon !== undefined) db.run('UPDATE groups SET icon = ? WHERE id = ?', b.icon, id);
          if (b.gradient !== undefined) db.run('UPDATE groups SET gradient = ? WHERE id = ?', b.gradient, id);
          if (b.bgImage !== undefined) db.run('UPDATE groups SET bg_image = ? WHERE id = ?', b.bgImage, id);
        });
        library.invalidate();
        void cleanupUploads();
        return { ok: true };
      },
    );

    admin.delete<{ Params: { id: string } }>('/api/admin/groups/:id', async (req) => {
      db.run('DELETE FROM groups WHERE id = ?', Number(req.params.id));
      library.invalidate();
      void cleanupUploads();
      return { ok: true };
    });

    admin.post<{ Body: { ids: number[] } }>(
      '/api/admin/groups/reorder',
      { schema: { body: { type: 'object', required: ['ids'], properties: { ids: { type: 'array', items: { type: 'integer' }, maxItems: 1000 } } } } },
      async (req) => {
        db.tx(() => req.body.ids.forEach((id, i) => db.run('UPDATE groups SET sort = ? WHERE id = ?', i, id)));
        library.invalidate();
        return { ok: true };
      },
    );

    // ---- Lists ----
    const dirsSchema = { type: 'array', items: { type: 'string', maxLength: 1000 }, maxItems: 100 } as const;

    const setDirs = (listId: number, dirs: string[]) => {
      const clean = [...new Set(dirs.map(normalizeRel))];
      db.run('DELETE FROM list_dirs WHERE list_id = ?', listId);
      for (const d of clean) db.run('INSERT INTO list_dirs (list_id, rel_path) VALUES (?, ?)', listId, d);
    };

    admin.get<{ Params: { id: string } }>('/api/admin/lists/:id', async (req) => {
      const l = db.get<Record<string, unknown>>('SELECT * FROM lists WHERE id = ?', Number(req.params.id));
      if (!l) throw notFound('Nie ma takiej listy');
      const dirs = db.all<{ rel_path: string }>('SELECT rel_path FROM list_dirs WHERE list_id = ? ORDER BY rel_path', l.id as number);
      return {
        list: {
          id: l.id,
          groupId: l.group_id,
          name: l.name,
          description: l.description,
          icon: l.icon,
          gradient: l.gradient,
          bgImage: l.bg_image,
          dirs: dirs.map((d) => d.rel_path),
        },
      };
    });

    admin.post<{ Body: VisualBody & { name: string; groupId: number; dirs?: string[] } }>(
      '/api/admin/lists',
      {
        schema: {
          body: {
            type: 'object',
            required: ['name', 'groupId'],
            properties: { ...visualProps, groupId: { type: 'integer' }, dirs: dirsSchema },
          },
        },
      },
      async (req, reply) => {
        checkVisual(req.body);
        const b = req.body;
        if (!db.get('SELECT 1 FROM groups WHERE id = ?', b.groupId)) throw notFound('Nie ma takiej grupy');
        const id = db.tx(() => {
          const sort = db.get<{ s: number }>('SELECT coalesce(max(sort), -1) + 1 AS s FROM lists WHERE group_id = ?', b.groupId)!.s;
          const res = db.run(
            'INSERT INTO lists (group_id, name, description, icon, gradient, bg_image, sort) VALUES (?, ?, ?, ?, ?, ?, ?)',
            b.groupId,
            b.name.trim(),
            b.description ?? null,
            b.icon ?? null,
            b.gradient ?? null,
            b.bgImage ?? null,
            sort,
          );
          const listId = Number(res.lastInsertRowid);
          setDirs(listId, b.dirs ?? []);
          return listId;
        });
        library.invalidate();
        reply.code(201);
        return { id };
      },
    );

    admin.patch<{ Params: { id: string }; Body: VisualBody & { groupId?: number; dirs?: string[] } }>(
      '/api/admin/lists/:id',
      { schema: { body: { type: 'object', properties: { ...visualProps, groupId: { type: 'integer' }, dirs: dirsSchema } } } },
      async (req) => {
        const id = Number(req.params.id);
        if (!db.get('SELECT 1 FROM lists WHERE id = ?', id)) throw notFound('Nie ma takiej listy');
        checkVisual(req.body);
        const b = req.body;
        if (b.groupId !== undefined && !db.get('SELECT 1 FROM groups WHERE id = ?', b.groupId)) {
          throw notFound('Nie ma takiej grupy');
        }
        db.tx(() => {
          if (b.name !== undefined) db.run('UPDATE lists SET name = ? WHERE id = ?', b.name.trim(), id);
          if (b.description !== undefined) db.run('UPDATE lists SET description = ? WHERE id = ?', b.description, id);
          if (b.icon !== undefined) db.run('UPDATE lists SET icon = ? WHERE id = ?', b.icon, id);
          if (b.gradient !== undefined) db.run('UPDATE lists SET gradient = ? WHERE id = ?', b.gradient, id);
          if (b.bgImage !== undefined) db.run('UPDATE lists SET bg_image = ? WHERE id = ?', b.bgImage, id);
          if (b.groupId !== undefined) {
            const sort = db.get<{ s: number }>('SELECT coalesce(max(sort), -1) + 1 AS s FROM lists WHERE group_id = ?', b.groupId)!.s;
            db.run('UPDATE lists SET group_id = ?, sort = ? WHERE id = ? AND group_id <> ?', b.groupId, sort, id, b.groupId);
          }
          if (b.dirs !== undefined) setDirs(id, b.dirs);
        });
        library.invalidate();
        void cleanupUploads();
        return { ok: true };
      },
    );

    admin.delete<{ Params: { id: string } }>('/api/admin/lists/:id', async (req) => {
      db.run('DELETE FROM lists WHERE id = ?', Number(req.params.id));
      library.invalidate();
      void cleanupUploads();
      return { ok: true };
    });

    admin.post<{ Body: { ids: number[] } }>(
      '/api/admin/lists/reorder',
      { schema: { body: { type: 'object', required: ['ids'], properties: { ids: { type: 'array', items: { type: 'integer' }, maxItems: 1000 } } } } },
      async (req) => {
        db.tx(() => req.body.ids.forEach((id, i) => db.run('UPDATE lists SET sort = ? WHERE id = ?', i, id)));
        library.invalidate();
        return { ok: true };
      },
    );

    // ---- Music directory browser ----
    admin.get<{ Querystring: { path?: string } }>('/api/admin/dirs', async (req) => {
      const rel = normalizeRel(req.query.path ?? '');
      const abs = await realPathInRoot(config.musicDir, resolveInRoot(config.musicDir, rel));
      if (!abs) throw notFound('Katalog niedostępny');
      let entries: fs.Dirent[];
      try {
        entries = await fsp.readdir(abs, { withFileTypes: true });
      } catch {
        throw notFound('Katalog niedostępny');
      }
      const dirs = [];
      for (const e of entries) {
        if (isIgnoredName(e.name)) continue;
        let isDir = e.isDirectory();
        if (e.isSymbolicLink()) {
          // Follow symlinks only while they stay inside the music library.
          const target = await realPathInRoot(config.musicDir, path.join(abs, e.name));
          isDir = !!target && ((await fsp.stat(target).catch(() => null))?.isDirectory() ?? false);
        }
        if (!isDir) continue;
        const childRel = rel ? `${rel}/${e.name}` : e.name;
        const [lo, hi] = dirRange(childRel)!;
        const trackCount = db.get<{ n: number }>(
          'SELECT count(*) AS n FROM tracks WHERE rel_path >= ? AND rel_path < ? AND missing_since IS NULL AND meta_error IS NULL',
          lo,
          hi,
        )!.n;
        const hasChildren = !!db.get(
          'SELECT 1 FROM tracks WHERE rel_path >= ? AND rel_path < ? AND dir <> ? LIMIT 1',
          lo,
          hi,
          childRel,
        );
        dirs.push({ name: e.name, path: childRel, trackCount, hasChildren });
      }
      dirs.sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }));
      return { path: rel, dirs };
    });

    // ---- Background image upload ----
    admin.post('/api/admin/uploads', async (req, reply) => {
      const file = await req.file({ limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
      if (!file) throw badRequest('Brak pliku');
      await fsp.mkdir(uploadsDir, { recursive: true });
      const tmp = path.join(uploadsDir, `.upload-${randomBytes(8).toString('hex')}`);
      try {
        await pipeline(file.file, fs.createWriteStream(tmp));
        if (file.file.truncated) throw new HttpError(413, 'Plik jest za duży (max 15 MB)');
        const fh = await fsp.open(tmp, 'r');
        const head = Buffer.alloc(16);
        await fh.read(head, 0, 16, 0);
        await fh.close();
        const ext = sniffImage(head);
        if (!ext) throw badRequest('Dozwolone formaty: JPG, PNG, WebP, AVIF');
        const name = `${randomBytes(16).toString('hex')}.${ext}`;
        await fsp.rename(tmp, path.join(uploadsDir, name));
        reply.code(201);
        return { url: `/uploads/${name}` };
      } finally {
        await fsp.rm(tmp, { force: true });
      }
    });

    // ---- Library scan & stats ----
    admin.get('/api/admin/scan', async () => ({ status: scanner.status }));
    admin.post('/api/admin/scan', async () => {
      void scanner.start();
      return { status: scanner.status };
    });

    admin.get('/api/admin/stats', async () => {
      const t = db.get<Record<string, number | null>>(
        `SELECT count(*) AS tracks, sum(duration) AS duration, sum(size) AS size, sum(lossless) AS lossless,
                sum(meta_error IS NOT NULL) AS errors
           FROM tracks WHERE missing_since IS NULL`,
      )!;
      const missing = db.get<{ n: number }>('SELECT count(*) AS n FROM tracks WHERE missing_since IS NOT NULL')!.n;
      const users = db.get<{ n: number }>('SELECT count(*) AS n FROM users')!.n;
      const plays = db.get<{ n: number }>('SELECT count(*) AS n FROM plays')!.n;
      return {
        tracks: t.tracks ?? 0,
        duration: t.duration ?? 0,
        size: t.size ?? 0,
        lossless: t.lossless ?? 0,
        errors: t.errors ?? 0,
        missing,
        users,
        plays,
        musicDir: config.musicDir,
      };
    });

    // ---- Tags admin ----
    admin.patch<{ Params: { id: string }; Body: { name?: string; color?: string | null } }>(
      '/api/admin/tags/:id',
      {
        schema: {
          body: {
            type: 'object',
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 40 },
              color: { anyOf: [{ type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }, { type: 'null' }] },
            },
          },
        },
      },
      async (req) => {
        const id = Number(req.params.id);
        if (!db.get('SELECT 1 FROM tags WHERE id = ?', id)) throw notFound('Nie ma takiego tagu');
        const { name, color } = req.body;
        if (name !== undefined && db.get('SELECT 1 FROM tags WHERE name = ? AND id <> ?', name.trim(), id)) {
          throw new HttpError(409, 'Tag o tej nazwie już istnieje');
        }
        db.tx(() => {
          if (name !== undefined) {
            db.run('UPDATE tags SET name = ? WHERE id = ?', name.trim(), id);
            refreshFts(db, db.all<{ track_id: number }>('SELECT track_id FROM track_tags WHERE tag_id = ?', id).map((r) => r.track_id));
          }
          if (color !== undefined) db.run('UPDATE tags SET color = ? WHERE id = ?', color, id);
        });
        return { ok: true };
      },
    );

    admin.delete<{ Params: { id: string } }>('/api/admin/tags/:id', async (req) => {
      const id = Number(req.params.id);
      db.tx(() => {
        const tracks = db.all<{ track_id: number }>('SELECT track_id FROM track_tags WHERE tag_id = ?', id).map((r) => r.track_id);
        db.run('DELETE FROM tags WHERE id = ?', id);
        refreshFts(db, tracks);
      });
      return { ok: true };
    });

    // ---- Backups ----
    admin.get('/api/admin/backups', async () => ({ backups: await backups.list(), dir: backups.dir }));
    admin.post('/api/admin/backups', async (_req, reply) => {
      reply.code(201);
      return { backup: await backups.create() };
    });
    admin.get<{ Params: { name: string } }>('/api/admin/backups/:name', async (req, reply) => {
      if (!backups.isValidName(req.params.name)) throw notFound();
      reply.header('Content-Disposition', `attachment; filename="${req.params.name}"`);
      return sendFile(req, reply, path.join(backups.dir, req.params.name), 'application/vnd.sqlite3', 'no-store');
    });
  });
}
