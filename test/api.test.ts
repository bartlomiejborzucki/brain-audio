import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp, CSRF_HEADER, CSRF_VALUE } from '../server/app.ts';
import { loadConfig } from '../server/config.ts';

const FIXTURES = path.resolve(import.meta.dirname, 'fixtures/music');
let tmp: string;
let app: FastifyInstance;
let adminCookie = '';
let userCookie = '';

type Body = Record<string, unknown>;

function cookieFrom(res: LightMyRequestResponse): string {
  const c = res.cookies.find((x) => x.name === 'ba_session');
  if (!c) throw new Error('no session cookie');
  return `ba_session=${c.value}`;
}

async function call(method: string, url: string, opts: { cookie?: string; body?: Body; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (method !== 'GET' && !(CSRF_HEADER in headers)) headers[CSRF_HEADER] = CSRF_VALUE;
  return app.inject({ method: method as 'GET', url, headers, payload: opts.body });
}

const json = (res: LightMyRequestResponse) => res.json() as Body & Record<string, any>;

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-audio-test-'));
  const config = loadConfig({
    musicDir: FIXTURES,
    configDir: path.join(tmp, 'config'),
    cacheDir: path.join(tmp, 'cache'),
    webDir: path.join(tmp, 'no-web'),
    adminUsername: 'admin',
    adminPassword: 'admin-password-1',
    logLevel: 'silent',
  });
  const built = await buildApp(config, { logger: false });
  app = built.app;
  await app.ready();
  await built.ctx.scanner.start();
  adminCookie = cookieFrom(await call('POST', '/api/auth/login', { body: { username: 'admin', password: 'admin-password-1' } }));
});

afterAll(async () => {
  await app?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('auth', () => {
  it('rejects anonymous access and bad passwords', async () => {
    expect((await call('GET', '/api/groups')).statusCode).toBe(401);
    expect((await call('POST', '/api/auth/login', { body: { username: 'admin', password: 'nope-nope' } })).statusCode).toBe(401);
    expect((await call('GET', '/api/auth/me', { cookie: adminCookie })).json().user.role).toBe('admin');
  });

  it('requires the CSRF header on state-changing requests', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/admin/scan', headers: { cookie: adminCookie } });
    expect(res.statusCode).toBe(403);
  });

  it('lets admins manage users and protects the last admin', async () => {
    const created = await call('POST', '/api/admin/users', { cookie: adminCookie, body: { username: 'ania', password: 'haslo-ani-1' } });
    expect(created.statusCode).toBe(201);
    expect((await call('POST', '/api/admin/users', { cookie: adminCookie, body: { username: 'ania', password: 'haslo-ani-1' } })).statusCode).toBe(409);
    userCookie = cookieFrom(await call('POST', '/api/auth/login', { body: { username: 'ania', password: 'haslo-ani-1' } }));
    expect((await call('GET', '/api/admin/users', { cookie: userCookie })).statusCode).toBe(403);

    const me = json(await call('GET', '/api/auth/me', { cookie: adminCookie })).user;
    const demote = await call('PATCH', `/api/admin/users/${me.id}`, { cookie: adminCookie, body: { role: 'user' } });
    expect(demote.statusCode).toBe(400);
  });
});

describe('library', () => {
  it('scans fixtures, reads metadata and skips Synology @eaDir', async () => {
    const r = json(await call('GET', '/api/tracks?limit=100&sort=path', { cookie: adminCookie }));
    const paths = r.tracks.map((t: Body) => t.path);
    expect(paths).not.toContain('@eaDir/x.mp3');
    expect(paths).not.toContain('Focus/broken.flac'); // unreadable files are hidden
    const flac = r.tracks.find((t: Body) => t.path === 'Relax/Chill/01 - ocean.flac');
    expect(flac).toMatchObject({ title: 'Ocean Drift', artist: 'Zażółć Gęślą', lossless: true, sampleRate: 96000, bitDepth: 24, mime: 'audio/flac' });
    const mp3 = r.tracks.find((t: Body) => t.path === 'Relax/Chill/02 - rain.mp3');
    expect(mp3).toMatchObject({ title: 'Night Rain', lossless: false });
  });

  it('searches without Polish diacritics', async () => {
    const r = json(await call('GET', `/api/tracks?q=${encodeURIComponent('zazolc gesla')}`, { cookie: adminCookie }));
    expect(r.tracks.map((t: Body) => t.title)).toEqual(['Ocean Drift']);
  });

  it('builds groups and lists from directories without overlapping siblings', async () => {
    const g = json(await call('POST', '/api/admin/groups', { cookie: adminCookie, body: { name: 'Relax', icon: 'Waves', gradient: 'ocean' } }));
    const l = json(await call('POST', '/api/admin/lists', { cookie: adminCookie, body: { name: 'Chill', groupId: g.id, icon: 'Armchair', dirs: ['Relax/Chill'] } }));
    const groups = json(await call('GET', '/api/groups', { cookie: userCookie })).groups;
    const list = groups[0].lists[0];
    expect(list).toMatchObject({ id: l.id, name: 'Chill', trackCount: 2 }); // "Chill Out" is not included
    expect(list.iconSvg).toContain('<path');

    expect((await call('POST', '/api/admin/lists', { cookie: adminCookie, body: { name: 'X', groupId: g.id, icon: '<script>' } })).statusCode).toBe(400);
    expect((await call('GET', '/api/admin/dirs?path=..%2F..', { cookie: adminCookie })).statusCode).toBe(400);
  });

  it('weights the queue by the user rating and keeps ratings per user', async () => {
    const tracks = json(await call('GET', '/api/tracks?source=list:1', { cookie: userCookie })).tracks;
    const [a, b] = tracks;
    await call('PUT', `/api/tracks/${a.id}/rating`, { cookie: userCookie, body: { stars: 5, favorite: true } });
    await call('PUT', `/api/tracks/${b.id}/rating`, { cookie: userCookie, body: { stars: 1 } });

    let firstIsLoved = 0;
    for (let i = 0; i < 60; i++) {
      const q = json(await call('GET', '/api/queue?source=list:1&count=2', { cookie: userCookie }));
      expect(q.tracks).toHaveLength(2);
      if (q.tracks[0].id === a.id) firstIsLoved++;
    }
    expect(firstIsLoved).toBeGreaterThan(50);

    const adminView = json(await call('GET', `/api/tracks/${a.id}`, { cookie: adminCookie })).track;
    expect(adminView.stars).toBeNull();
    const favs = json(await call('GET', '/api/tracks?source=favorites', { cookie: userCookie }));
    expect(favs.total).toBe(1);
  });

  it('shares tags between users and indexes them for search', async () => {
    const tag = json(await call('POST', '/api/tags', { cookie: userCookie, body: { name: 'Acoustic', color: '#e0b54a' } })).tag;
    const track = json(await call('GET', '/api/tracks?q=night', { cookie: userCookie })).tracks[0];
    const tagged = json(await call('POST', `/api/tracks/${track.id}/tags`, { cookie: userCookie, body: { tagId: tag.id } })).track;
    expect(tagged.tags.map((t: Body) => t.name)).toEqual(['Acoustic']);
    const found = json(await call('GET', '/api/tracks?q=acoust', { cookie: adminCookie }));
    expect(found.tracks.map((t: Body) => t.id)).toContain(track.id);
    const bySource = json(await call('GET', `/api/tracks?source=tag:${tag.id}`, { cookie: adminCookie }));
    expect(bySource.total).toBe(1);
  });
});

describe('streaming', () => {
  it('serves original bytes with Range support', async () => {
    const t = json(await call('GET', '/api/tracks?q=ocean', { cookie: userCookie })).tracks[0];
    const original = fs.readFileSync(path.join(FIXTURES, t.path));

    const full = await call('GET', `/api/tracks/${t.id}/stream`, { cookie: userCookie });
    expect(full.statusCode).toBe(200);
    expect(full.headers['content-type']).toBe('audio/flac');
    expect(full.headers['accept-ranges']).toBe('bytes');
    expect(full.rawPayload.equals(original)).toBe(true);

    const part = await call('GET', `/api/tracks/${t.id}/stream`, { cookie: userCookie, headers: { range: 'bytes=100-199' } });
    expect(part.statusCode).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 100-199/${original.length}`);
    expect(part.rawPayload.equals(original.subarray(100, 200))).toBe(true);

    const suffix = await call('GET', `/api/tracks/${t.id}/stream`, { cookie: userCookie, headers: { range: 'bytes=-10' } });
    expect(suffix.rawPayload.equals(original.subarray(original.length - 10))).toBe(true);

    const bad = await call('GET', `/api/tracks/${t.id}/stream`, { cookie: userCookie, headers: { range: `bytes=${original.length + 5}-` } });
    expect(bad.statusCode).toBe(416);

    expect((await call('GET', `/api/tracks/${t.id}/stream`)).statusCode).toBe(401);
  });

  it('extracts embedded covers and falls back to folder images', async () => {
    const all = json(await call('GET', '/api/tracks?limit=100', { cookie: userCookie })).tracks;
    const flac = all.find((t: Body) => String(t.path).endsWith('ocean.flac'));
    const m4a = all.find((t: Body) => String(t.path).endsWith('focus.m4a'));
    const wav = all.find((t: Body) => String(t.path).endsWith('bonus.wav'));
    expect((await call('GET', `/api/tracks/${flac.id}/cover`, { cookie: userCookie })).headers['content-type']).toBe('image/png');
    expect((await call('GET', `/api/tracks/${m4a.id}/cover`, { cookie: userCookie })).statusCode).toBe(200);
    expect((await call('GET', `/api/tracks/${wav.id}/cover`, { cookie: userCookie })).statusCode).toBe(404);
  });

  it('records plays for history and stats', async () => {
    const t = json(await call('GET', '/api/tracks?q=ocean', { cookie: userCookie })).tracks[0];
    expect((await call('POST', '/api/plays', { cookie: userCookie, body: { trackId: t.id, listId: 1, seconds: 42 } })).statusCode).toBe(200);
    const h = json(await call('GET', '/api/me/history', { cookie: userCookie })).history;
    expect(h[0]).toMatchObject({ seconds: 42, track: { id: t.id } });
    expect(json(await call('GET', '/api/me/stats', { cookie: userCookie }))).toMatchObject({ plays: 1, seconds: 42 });
  });
});

describe('backups', () => {
  it('creates a consistent SQLite snapshot', async () => {
    const res = await call('POST', '/api/admin/backups', { cookie: adminCookie });
    expect(res.statusCode).toBe(201);
    const { backup } = json(res);
    const file = path.join(tmp, 'config', 'backups', backup.name);
    expect(fs.readFileSync(file).subarray(0, 15).toString()).toBe('SQLite format 3');
    const dl = await call('GET', `/api/admin/backups/${backup.name}`, { cookie: adminCookie });
    expect(dl.statusCode).toBe(200);
    expect((await call('GET', '/api/admin/backups/..%2Fdb%2Fbrain-audio.sqlite', { cookie: adminCookie })).statusCode).toBe(404);
  });
});
