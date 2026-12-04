import fs from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import { registerAuthHooks } from './auth/session.ts';
import { Backups } from './backup/backup.ts';
import type { Config } from './config.ts';
import { openDb, type Db } from './db/db.ts';
import { adminRoutes } from './routes/admin.ts';
import { authRoutes } from './routes/auth.ts';
import { LibraryCache, libraryRoutes } from './routes/library.ts';
import { streamRoutes } from './routes/stream.ts';
import { ensureAdmin, userRoutes } from './routes/users.ts';
import { Covers } from './scanner/covers.ts';
import { Scanner } from './scanner/scanner.ts';
import type { AppContext } from './types.ts';

export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'brain-audio';

const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';

export interface BuiltApp {
  app: FastifyInstance;
  ctx: AppContext & { library: LibraryCache; covers: Covers };
}

export async function buildApp(config: Config, opts: { db?: Db; logger?: boolean } = {}): Promise<BuiltApp> {
  const app = Fastify({
    logger: opts.logger === false ? false : { level: config.logLevel },
    trustProxy: config.trustProxy,
    // Per-request logs are noise for a home server (and audio range requests are many).
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 1024 * 1024,
  });

  const db = opts.db ?? openDb(path.join(config.configDir, 'db', 'brain-audio.sqlite'));
  const scanner = new Scanner(db, config.musicDir, app.log, config.missingPurgeDays);
  const backups = new Backups(db, config.configDir, config.backupKeep, app.log);
  const library = new LibraryCache();
  const covers = new Covers(db, config.musicDir, config.cacheDir);
  scanner.onFinish(() => {
    library.invalidate();
    covers.clearDirCache();
  });
  const ctx = { config, db, scanner, backups, library, covers };

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown; code?: string }, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error({ err }, 'Request failed');
    const message = err.validation ? `Nieprawidłowe dane: ${err.message}` : status >= 500 ? 'Błąd serwera' : err.message;
    reply.code(status).send({ error: message });
  });

  await app.register(cookie);
  await app.register(multipart);
  registerAuthHooks(app, ctx);

  // CSRF: state-changing requests must carry a custom header, which cross-site forms cannot send
  // and cross-origin fetch cannot send without a CORS preflight (which we never allow).
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    if (req.headers[CSRF_HEADER] !== CSRF_VALUE) {
      reply.code(403).send({ error: 'Brak nagłówka żądania aplikacji' });
    }
  });

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('X-Frame-Options', 'SAMEORIGIN');
    reply.header('Permissions-Policy', PERMISSIONS_POLICY);
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    reply.header('Cross-Origin-Resource-Policy', 'same-origin');
    // Only meaningful (and only honoured by browsers) over HTTPS; behind a proxy this needs TRUST_PROXY.
    if (req.protocol === 'https') reply.header('Strict-Transport-Security', 'max-age=31536000');
    const type = String(reply.getHeader('content-type') ?? '');
    if (type.startsWith('text/html')) reply.header('Content-Security-Policy', CSP);
    if (req.url.startsWith('/api/') && !reply.hasHeader('cache-control')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.get('/api/health', async () => ({ ok: true, scan: scanner.status.running ? 'running' : 'idle' }));

  await app.register(async (a) => authRoutes(a, ctx));
  await app.register(async (a) => userRoutes(a, ctx));
  await app.register(async (a) => streamRoutes(a, ctx));
  await app.register(async (a) => libraryRoutes(a, ctx));
  await app.register(async (a) => adminRoutes(a, ctx));

  // ---- Static web app (precompressed .br/.gz from the build) ----
  const indexFile = path.join(config.webDir, 'index.html');
  const hasWeb = fs.existsSync(indexFile);
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: config.webDir,
      preCompressed: true,
      // Look files up per request so a rebuilt web app never needs a server restart.
      wildcard: true,
      // Serve index.html for "/" (a bare directory request would otherwise be answered with 403).
      index: 'index.html',
      cacheControl: false,
      setHeaders(res, file) {
        const rel = path.relative(config.webDir, file);
        if (rel.startsWith('assets' + path.sep)) {
          res.header('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (/^(sw\.js|workbox-.*\.js|index\.html|manifest\.webmanifest|registerSW\.js)$/.test(rel)) {
          res.header('Cache-Control', 'no-cache');
        } else {
          res.header('Cache-Control', 'public, max-age=86400');
        }
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    const isPage = req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/uploads/');
    if (hasWeb && isPage && !path.extname(req.url.split('?')[0])) {
      reply.header('Cache-Control', 'no-cache');
      return reply.sendFile('index.html');
    }
    reply.code(404).send({ error: 'Nie znaleziono' });
  });

  app.addHook('onReady', async () => {
    await ensureAdmin(ctx, app.log);
  });

  app.addHook('onClose', async () => {
    scanner.stop();
    backups.stop();
    if (!opts.db) db.close();
  });

  return { app, ctx };
}
