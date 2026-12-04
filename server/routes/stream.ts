import fs from 'node:fs';
import fsp from 'node:fs/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireUser } from '../auth/session.ts';
import type { Covers } from '../scanner/covers.ts';
import { notFound, type AppContext } from '../types.ts';
import { audioMime, realPathInRoot, resolveInRoot } from '../util/paths.ts';

type Range = { start: number; end: number } | 'invalid' | null;

export function parseRange(header: string | undefined, size: number): Range {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)(?:,.*)?$/.exec(header.trim());
  if (!m) return 'invalid';
  const [, a, b] = m;
  let start: number;
  let end: number;
  if (a === '' && b === '') return 'invalid';
  if (a === '') {
    const suffix = Number(b);
    if (suffix === 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === '' ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (start > end || start >= size) return 'invalid';
  return { start, end };
}

/** Streams an immutable-ish file with full HTTP Range / conditional request support. */
export async function sendFile(
  req: FastifyRequest,
  reply: FastifyReply,
  file: string,
  mime: string,
  cacheControl: string,
) {
  let st: fs.Stats;
  try {
    st = await fsp.stat(file);
  } catch {
    throw notFound('Plik niedostępny');
  }
  const size = st.size;
  const etag = `"${size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  reply
    .header('Accept-Ranges', 'bytes')
    .header('ETag', etag)
    .header('Last-Modified', st.mtime.toUTCString())
    .header('Cache-Control', cacheControl)
    .header('Content-Type', mime);

  const rangeHeader = req.headers.range;
  if (req.headers['if-none-match'] === etag && !rangeHeader) {
    return reply.code(304).send();
  }

  const ifRange = req.headers['if-range'];
  const range = ifRange && ifRange !== etag ? null : parseRange(rangeHeader, size);
  if (range === 'invalid') {
    return reply.code(416).header('Content-Range', `bytes */${size}`).send();
  }
  if (range === null) {
    reply.header('Content-Length', size);
    if (req.method === 'HEAD') return reply.send();
    return reply.send(fs.createReadStream(file, { highWaterMark: 256 * 1024 }));
  }
  reply
    .code(206)
    .header('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
    .header('Content-Length', range.end - range.start + 1);
  if (req.method === 'HEAD') return reply.send();
  return reply.send(fs.createReadStream(file, { start: range.start, end: range.end, highWaterMark: 256 * 1024 }));
}

export async function streamRoutes(app: FastifyInstance, ctx: AppContext & { covers: Covers }) {
  const { db, config, covers } = ctx;

  app.get<{ Params: { id: string } }>(
    '/api/tracks/:id/stream',
    { preHandler: requireUser, exposeHeadRoute: true },
    async (req, reply) => {
      const t = db.get<{ rel_path: string }>(
        'SELECT rel_path FROM tracks WHERE id = ? AND missing_since IS NULL AND meta_error IS NULL',
        Number(req.params.id),
      );
      if (!t) throw notFound('Nie ma takiego utworu');
      const file = await realPathInRoot(config.musicDir, resolveInRoot(config.musicDir, t.rel_path));
      if (!file) throw notFound('Plik niedostępny');
      // Original bytes, never transcoded: lossless files stay lossless.
      return sendFile(req, reply, file, audioMime(t.rel_path), 'private, max-age=604800');
    },
  );

  app.get<{ Params: { id: string }; Querystring: { v?: string } }>(
    '/api/tracks/:id/cover',
    { preHandler: requireUser },
    async (req, reply) => {
      const cover = await covers.get(Number(req.params.id));
      if (!cover) {
        reply.header('Cache-Control', 'private, max-age=3600');
        throw notFound('Brak okładki');
      }
      const cc = req.query.v ? 'private, max-age=31536000, immutable' : 'private, max-age=86400';
      return sendFile(req, reply, cover.file, cover.mime, cc);
    },
  );
}
