import type { FastifyInstance } from 'fastify';
import { parseFile } from 'music-metadata';
import { requireUser } from '../auth/session.ts';
import { iconSvg } from '../icons.ts';
import { weightedSample, RECENT_WINDOW_MS, type Candidate } from '../queue/weighted.ts';
import { ftsQuery, refreshFts } from '../search.ts';
import { badRequest, notFound, type AppContext } from '../types.ts';
import { realPathInRoot, resolveInRoot } from '../util/paths.ts';
import {
  PLAYABLE,
  TRACK_COLS,
  dirsCondition,
  groupDirs,
  listDirs,
  serializeTracks,
  tracksByIds,
  type TrackRow,
} from './tracks-common.ts';

interface GroupRow {
  id: number;
  name: string;
  icon: string | null;
  gradient: string | null;
  bg_image: string | null;
  sort: number;
}
interface ListRow extends GroupRow {
  group_id: number;
  description: string | null;
}

/** Cache of the groups/lists tree incl. track counts; invalidated on scans and admin edits. */
export class LibraryCache {
  private groups: unknown = null;
  invalidate(): void {
    this.groups = null;
  }
  getGroups(build: () => unknown): unknown {
    this.groups ??= build();
    return this.groups;
  }
}

type Source =
  | { kind: 'list'; id: number }
  | { kind: 'group'; id: number }
  | { kind: 'groupfav'; id: number }
  | { kind: 'favorites' }
  | { kind: 'tag'; id: number }
  | { kind: 'all' };

export function parseSource(s: string | undefined): Source {
  if (!s || s === 'all') return { kind: 'all' };
  if (s === 'favorites') return { kind: 'favorites' };
  const m = /^(list|group|groupfav|tag):(\d+)$/.exec(s);
  if (!m) throw badRequest('Nieprawidłowe źródło');
  return { kind: m[1] as 'list' | 'group' | 'groupfav' | 'tag', id: Number(m[2]) };
}

export async function libraryRoutes(app: FastifyInstance, ctx: AppContext & { library: LibraryCache }) {
  const { db, config, library } = ctx;
  app.addHook('preHandler', requireUser);

  /** WHERE fragment + params for a source (expects aliases t = tracks, r = ratings of current user). */
  function sourceWhere(src: Source): { sql: string; params: (string | number)[] } {
    switch (src.kind) {
      case 'all':
        return { sql: '1', params: [] };
      case 'favorites':
        return { sql: 'r.favorite = 1', params: [] };
      case 'tag':
        return { sql: 'EXISTS (SELECT 1 FROM track_tags x WHERE x.track_id = t.id AND x.tag_id = ?)', params: [src.id] };
      case 'list': {
        if (!db.get('SELECT 1 FROM lists WHERE id = ?', src.id)) throw notFound('Nie ma takiej listy');
        return dirsCondition(listDirs(db, src.id));
      }
      case 'group':
      case 'groupfav': {
        if (!db.get('SELECT 1 FROM groups WHERE id = ?', src.id)) throw notFound('Nie ma takiej grupy');
        const c = dirsCondition(groupDirs(db, src.id));
        return src.kind === 'groupfav' ? { sql: `${c.sql} AND r.favorite = 1`, params: c.params } : c;
      }
    }
  }

  function countFor(dirs: string[]): number {
    const c = dirsCondition(dirs);
    return db.get<{ n: number }>(`SELECT count(*) AS n FROM tracks t WHERE ${PLAYABLE} AND ${c.sql}`, ...c.params)!.n;
  }

  app.get('/api/groups', async () => {
    const groups = library.getGroups(() => {
      const gs = db.all<GroupRow>('SELECT * FROM groups ORDER BY sort, id');
      const ls = db.all<ListRow>('SELECT * FROM lists ORDER BY sort, id');
      return gs.map((g) => ({
        id: g.id,
        name: g.name,
        icon: g.icon,
        iconSvg: iconSvg(g.icon),
        gradient: g.gradient,
        bgImage: g.bg_image,
        lists: ls
          .filter((l) => l.group_id === g.id)
          .map((l) => ({
            id: l.id,
            groupId: l.group_id,
            name: l.name,
            description: l.description,
            icon: l.icon,
            iconSvg: iconSvg(l.icon),
            gradient: l.gradient,
            bgImage: l.bg_image,
            trackCount: countFor(listDirs(db, l.id)),
          })),
      }));
    });
    return { groups };
  });

  app.get<{
    Querystring: { q?: string; source?: string; sort?: string; limit?: number; offset?: number };
  }>(
    '/api/tracks',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            q: { type: 'string', maxLength: 200 },
            source: { type: 'string', maxLength: 40 },
            sort: { type: 'string', enum: ['added', 'title', 'artist', 'rating', 'path'] },
            limit: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
            offset: { type: 'integer', minimum: 0, default: 0 },
          },
        },
      },
    },
    async (req) => {
      const userId = req.user!.id;
      const src = parseSource(req.query.source);
      const w = sourceWhere(src);
      const where = [PLAYABLE, w.sql];
      const params: (string | number)[] = [userId, ...w.params];
      const fts = req.query.q ? ftsQuery(req.query.q) : null;
      if (fts) {
        where.push('t.id IN (SELECT rowid FROM tracks_fts WHERE tracks_fts MATCH ?)');
        params.push(fts);
      }
      const order =
        {
          added: 't.added_at DESC, t.id DESC',
          title: 't.title COLLATE NOCASE, t.id',
          artist: 't.artist COLLATE NOCASE, t.album COLLATE NOCASE, t.disc_no, t.track_no, t.id',
          rating: 'r.favorite DESC, coalesce(r.stars, 0) DESC, t.title COLLATE NOCASE',
          path: 't.rel_path',
        }[req.query.sort ?? (fts ? 'title' : 'added')] ?? 't.added_at DESC';
      const base = `FROM tracks t LEFT JOIN ratings r ON r.track_id = t.id AND r.user_id = ? WHERE ${where.join(' AND ')}`;
      const total = db.get<{ n: number }>(`SELECT count(*) AS n ${base}`, ...params)!.n;
      const rows = db.all<TrackRow>(
        `SELECT ${TRACK_COLS} ${base} ORDER BY ${order} LIMIT ? OFFSET ?`,
        ...params,
        req.query.limit ?? 100,
        req.query.offset ?? 0,
      );
      return { total, tracks: serializeTracks(db, rows) };
    },
  );

  app.get<{ Params: { id: string } }>('/api/tracks/:id', async (req) => {
    const [t] = tracksByIds(db, req.user!.id, [Number(req.params.id)]);
    if (!t) throw notFound('Nie ma takiego utworu');
    return { track: t };
  });

  /** Live metadata read straight from the file (all common tags + technical format). */
  app.get<{ Params: { id: string } }>('/api/tracks/:id/details', async (req) => {
    const t = db.get<{ rel_path: string; size: number; mtime: number; added_at: number }>(
      'SELECT rel_path, size, mtime, added_at FROM tracks WHERE id = ?',
      Number(req.params.id),
    );
    if (!t) throw notFound('Nie ma takiego utworu');
    const file = { path: t.rel_path, size: t.size, modified: t.mtime, addedAt: t.added_at };
    const abs = await realPathInRoot(config.musicDir, resolveInRoot(config.musicDir, t.rel_path));
    if (!abs) return { file, error: 'Plik niedostępny' };
    try {
      const meta = await parseFile(abs, { duration: false, skipCovers: true });
      const { picture: _p, ...common } = meta.common;
      return {
        file,
        format: {
          container: meta.format.container,
          codec: meta.format.codec,
          codecProfile: meta.format.codecProfile,
          lossless: meta.format.lossless,
          sampleRate: meta.format.sampleRate,
          bitsPerSample: meta.format.bitsPerSample,
          bitrate: meta.format.bitrate,
          channels: meta.format.numberOfChannels,
          duration: meta.format.duration,
          tool: meta.format.tool,
          tagTypes: meta.format.tagTypes,
        },
        common,
      };
    } catch (err) {
      // Parser errors can carry absolute server paths: log them, show a generic message.
      req.log.warn({ err, track: t.rel_path }, 'Cannot read track metadata');
      return { file, error: 'Nie udało się odczytać metadanych pliku' };
    }
  });

  app.put<{ Params: { id: string }; Body: { stars?: number | null; favorite?: boolean } }>(
    '/api/tracks/:id/rating',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            stars: { anyOf: [{ type: 'integer', minimum: 1, maximum: 5 }, { type: 'null' }] },
            favorite: { type: 'boolean' },
          },
        },
      },
    },
    async (req) => {
      const userId = req.user!.id;
      const trackId = Number(req.params.id);
      if (!db.get('SELECT 1 FROM tracks WHERE id = ?', trackId)) throw notFound('Nie ma takiego utworu');
      const cur = db.get<{ stars: number | null; favorite: number }>(
        'SELECT stars, favorite FROM ratings WHERE user_id = ? AND track_id = ?',
        userId,
        trackId,
      );
      const stars = req.body.stars !== undefined ? req.body.stars : (cur?.stars ?? null);
      const favorite = req.body.favorite !== undefined ? req.body.favorite : !!cur?.favorite;
      if (stars === null && !favorite) {
        db.run('DELETE FROM ratings WHERE user_id = ? AND track_id = ?', userId, trackId);
      } else {
        db.run(
          `INSERT INTO ratings (user_id, track_id, stars, favorite, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (user_id, track_id) DO UPDATE SET stars = excluded.stars, favorite = excluded.favorite,
             updated_at = excluded.updated_at`,
          userId,
          trackId,
          stars,
          favorite ? 1 : 0,
          Date.now(),
        );
      }
      return { stars, favorite };
    },
  );

  // ---- Tags (shared between users) ----
  app.get('/api/tags', async () => {
    const tags = db.all<{ id: number; name: string; color: string | null; count: number }>(
      `SELECT g.id, g.name, g.color,
              (SELECT count(*) FROM track_tags tt JOIN tracks t ON t.id = tt.track_id
                WHERE tt.tag_id = g.id AND ${PLAYABLE}) AS count
         FROM tags g ORDER BY g.name COLLATE NOCASE`,
    );
    return { tags };
  });

  const tagNameSchema = { type: 'string', minLength: 1, maxLength: 40 } as const;
  const colorSchema = { anyOf: [{ type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }, { type: 'null' }] } as const;

  app.post<{ Body: { name: string; color?: string | null } }>(
    '/api/tags',
    { schema: { body: { type: 'object', required: ['name'], properties: { name: tagNameSchema, color: colorSchema } } } },
    async (req) => {
      const name = req.body.name.trim().replace(/\s+/g, ' ');
      if (!name) throw badRequest('Nazwa tagu jest wymagana');
      const existing = db.get<{ id: number; name: string; color: string | null }>(
        'SELECT id, name, color FROM tags WHERE name = ?',
        name,
      );
      if (existing) return { tag: existing };
      const res = db.run('INSERT INTO tags (name, color) VALUES (?, ?)', name, req.body.color ?? null);
      return { tag: { id: Number(res.lastInsertRowid), name, color: req.body.color ?? null } };
    },
  );

  app.post<{ Params: { id: string }; Body: { tagId: number } }>(
    '/api/tracks/:id/tags',
    { schema: { body: { type: 'object', required: ['tagId'], properties: { tagId: { type: 'integer' } } } } },
    async (req) => {
      const trackId = Number(req.params.id);
      if (!db.get('SELECT 1 FROM tracks WHERE id = ?', trackId)) throw notFound('Nie ma takiego utworu');
      if (!db.get('SELECT 1 FROM tags WHERE id = ?', req.body.tagId)) throw notFound('Nie ma takiego tagu');
      db.tx(() => {
        db.run(
          'INSERT OR IGNORE INTO track_tags (track_id, tag_id, added_by, added_at) VALUES (?, ?, ?, ?)',
          trackId,
          req.body.tagId,
          req.user!.id,
          Date.now(),
        );
        refreshFts(db, [trackId]);
      });
      return { track: tracksByIds(db, req.user!.id, [trackId])[0] };
    },
  );

  app.delete<{ Params: { id: string; tagId: string } }>('/api/tracks/:id/tags/:tagId', async (req) => {
    const trackId = Number(req.params.id);
    db.tx(() => {
      db.run('DELETE FROM track_tags WHERE track_id = ? AND tag_id = ?', trackId, Number(req.params.tagId));
      refreshFts(db, [trackId]);
    });
    return { track: tracksByIds(db, req.user!.id, [trackId])[0] ?? null };
  });

  // ---- Queue: weighted by the user's ratings ----
  app.get<{ Querystring: { source?: string; count?: number; exclude?: string; tag?: number } }>(
    '/api/queue',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            source: { type: 'string', maxLength: 40 },
            count: { type: 'integer', minimum: 1, maximum: 200, default: 30 },
            exclude: { type: 'string', maxLength: 8000, pattern: '^[0-9,]*$' },
            tag: { type: 'integer' },
          },
        },
      },
    },
    async (req) => {
      const userId = req.user!.id;
      const now = Date.now();
      const w = sourceWhere(parseSource(req.query.source));
      const where = [PLAYABLE, w.sql];
      const params: (string | number)[] = [userId, ...w.params];
      if (req.query.tag) {
        where.push('EXISTS (SELECT 1 FROM track_tags x WHERE x.track_id = t.id AND x.tag_id = ?)');
        params.push(req.query.tag);
      }
      const rows = db.all<{ id: number; stars: number | null; favorite: number }>(
        `SELECT t.id, r.stars, coalesce(r.favorite, 0) AS favorite
           FROM tracks t LEFT JOIN ratings r ON r.track_id = t.id AND r.user_id = ?
          WHERE ${where.join(' AND ')}`,
        ...params,
      );
      const recent = new Map(
        db
          .all<{ track_id: number; last: number }>(
            'SELECT track_id, max(played_at) AS last FROM plays WHERE user_id = ? AND played_at > ? GROUP BY track_id',
            userId,
            now - RECENT_WINDOW_MS,
          )
          .map((r) => [r.track_id, r.last]),
      );
      const exclude = new Set((req.query.exclude ?? '').split(',').filter(Boolean).map(Number));
      const all: Candidate[] = rows.map((r) => ({
        id: r.id,
        stars: r.stars,
        favorite: !!r.favorite,
        lastPlayed: recent.get(r.id) ?? null,
      }));
      const count = req.query.count ?? 30;
      let pool = all.filter((c) => !exclude.has(c.id));
      // Everything already queued: start a new round over the whole source.
      if (pool.length === 0) pool = all;
      const picked = weightedSample(pool, count, now);
      return { total: all.length, tracks: tracksByIds(db, userId, picked.map((c) => c.id)) };
    },
  );

  // ---- Listening history ----
  app.post<{ Body: { trackId: number; listId?: number | null; seconds: number } }>(
    '/api/plays',
    {
      schema: {
        body: {
          type: 'object',
          required: ['trackId', 'seconds'],
          properties: {
            trackId: { type: 'integer' },
            listId: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
            seconds: { type: 'integer', minimum: 0, maximum: 86400 },
          },
        },
      },
    },
    async (req) => {
      const { trackId, listId, seconds } = req.body;
      if (!db.get('SELECT 1 FROM tracks WHERE id = ?', trackId)) throw notFound('Nie ma takiego utworu');
      const list = listId && db.get('SELECT 1 FROM lists WHERE id = ?', listId) ? listId : null;
      db.run(
        'INSERT INTO plays (user_id, track_id, list_id, played_at, seconds) VALUES (?, ?, ?, ?, ?)',
        req.user!.id,
        trackId,
        list,
        Date.now(),
        seconds,
      );
      return { ok: true };
    },
  );

  app.get<{ Querystring: { limit?: number } }>(
    '/api/me/history',
    { schema: { querystring: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 } } } } },
    async (req) => {
      const rows = db.all<{ track_id: number; played_at: number; seconds: number; list_id: number | null }>(
        'SELECT track_id, played_at, seconds, list_id FROM plays WHERE user_id = ? ORDER BY played_at DESC LIMIT ?',
        req.user!.id,
        req.query.limit ?? 50,
      );
      const tracks = new Map(tracksByIds(db, req.user!.id, [...new Set(rows.map((r) => r.track_id))]).map((t) => [t.id, t]));
      return {
        history: rows
          .filter((r) => tracks.has(r.track_id))
          .map((r) => ({ playedAt: r.played_at, seconds: r.seconds, listId: r.list_id, track: tracks.get(r.track_id) })),
      };
    },
  );

  app.get('/api/me/stats', async (req) => {
    const id = req.user!.id;
    const p = db.get<{ plays: number; seconds: number | null }>(
      'SELECT count(*) AS plays, sum(seconds) AS seconds FROM plays WHERE user_id = ?',
      id,
    )!;
    const r = db.get<{ rated: number; favorites: number | null }>(
      'SELECT count(stars) AS rated, sum(favorite) AS favorites FROM ratings WHERE user_id = ?',
      id,
    )!;
    return { plays: p.plays, seconds: p.seconds ?? 0, rated: r.rated, favorites: r.favorites ?? 0 };
  });
}
