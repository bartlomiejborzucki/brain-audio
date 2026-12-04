import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp, CSRF_HEADER, CSRF_VALUE, type BuiltApp } from '../server/app.ts';
import { loadConfig, parseTrustProxy, PRIVATE_PROXIES } from '../server/config.ts';
import { hashPassword, needsRehash, validatePassword } from '../server/auth/password.ts';
import { LoginLimiter, RateLimiter } from '../server/auth/session.ts';
import { scryptSync, randomBytes } from 'node:crypto';

const FIXTURES = path.resolve(import.meta.dirname, 'fixtures/music');
const PASSWORD = 'admin-password-1';
// Address of a reverse proxy on the Docker bridge, and of clients on the internet.
const PROXY = '172.17.0.1';
const CLIENT = '203.0.113.7';

let tmp: string;
let built: BuiltApp;
let app: FastifyInstance;

type Opts = { cookie?: string; body?: Record<string, unknown>; headers?: Record<string, string>; remote?: string };

function call(method: string, url: string, opts: Opts = {}) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (method !== 'GET') headers[CSRF_HEADER] = CSRF_VALUE;
  return app.inject({ method: method as 'GET', url, headers, payload: opts.body, remoteAddress: opts.remote ?? PROXY });
}

function cookieFrom(res: LightMyRequestResponse): string {
  const c = res.cookies.find((x) => x.name === 'ba_session');
  if (!c) throw new Error(`no session cookie (HTTP ${res.statusCode})`);
  return `ba_session=${c.value}`;
}

const login = (username: string, password: string, opts: Opts = {}) =>
  call('POST', '/api/auth/login', { ...opts, body: { username, password } });

async function createUser(username: string, password: string, adminCookie: string) {
  const res = await call('POST', '/api/admin/users', { cookie: adminCookie, body: { username, password } });
  expect(res.statusCode).toBe(201);
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-audio-sec-'));
  // Library copy with symlinks: one escaping the library (dir + file), one staying inside it.
  const music = path.join(tmp, 'music');
  fs.cpSync(FIXTURES, music, { recursive: true });
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(outside);
  fs.copyFileSync(path.join(FIXTURES, 'Relax/Chill/01 - ocean.flac'), path.join(outside, 'secret.flac'));
  fs.symlinkSync(outside, path.join(music, 'Leak'));
  fs.symlinkSync(path.join(outside, 'secret.flac'), path.join(music, 'Relax/leaked.flac'));
  fs.symlinkSync(path.join(music, 'Relax/Chill/02 - rain.mp3'), path.join(music, 'Focus/rain-link.mp3'));

  const config = loadConfig({
    musicDir: music,
    configDir: path.join(tmp, 'config'),
    cacheDir: path.join(tmp, 'cache'),
    webDir: path.join(tmp, 'no-web'),
    adminUsername: 'admin',
    adminPassword: PASSWORD,
    logLevel: 'silent',
    trustProxy: PRIVATE_PROXIES,
  });
  built = await buildApp(config, { logger: false });
  app = built.app;
  await app.ready();
  await built.ctx.scanner.start();
});

afterAll(async () => {
  await app?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('TRUST_PROXY parsing', () => {
  it('never trusts every hop', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('true')).toBe(PRIVATE_PROXIES);
    expect(parseTrustProxy('1')).toBe(PRIVATE_PROXIES);
    expect(parseTrustProxy(' 172.18.0.1 , 10.0.0.0/8 ')).toBe('172.18.0.1,10.0.0.0/8');
  });
});

describe('rate limiting', () => {
  it('cannot be reset by flooding the limiter with junk keys', () => {
    const l = new RateLimiter(8, 60_000, 1000);
    for (let i = 0; i < 8; i++) l.fail('victim');
    expect(l.check('victim')).toBe(false);
    for (let i = 0; i < 999; i++) l.fail(`junk-${i}`);
    expect(l.size).toBeLessThanOrEqual(1000);
    expect(l.check('victim')).toBe(false);
  });

  it('evicts expired entries first, then the oldest', () => {
    const l = new RateLimiter(1, 60_000, 3);
    l.fail('a');
    l.fail('b');
    l.fail('c');
    l.fail('d');
    expect(l.size).toBe(3);
    expect(l.check('a')).toBe(true); // oldest, evicted
    expect(l.check('d')).toBe(false);
  });

  it('limits one account across many client addresses', () => {
    const l = new LoginLimiter();
    for (let i = 0; i < 50; i++) l.fail(`198.51.100.${i}`, 'Admin');
    expect(l.check('192.0.2.1', 'admin')).toBe(false);
    expect(l.check('192.0.2.1', 'ania')).toBe(true);
  });

  it('limits one client spraying many accounts', () => {
    const l = new LoginLimiter();
    for (let i = 0; i < 30; i++) l.fail('192.0.2.9', `user${i}`);
    expect(l.check('192.0.2.9', 'someone-else')).toBe(false);
  });

  it('takes the client address from the trusted proxy, not from a spoofed X-Forwarded-For', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 9; i++) {
      // The client prepends a fake address; the proxy appends the real one.
      const res = await login('admin', 'wrong-password', { headers: { 'x-forwarded-for': `10.66.0.${i}, ${CLIENT}` } });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 8).every((c) => c === 401)).toBe(true);
    expect(codes[8]).toBe(429);
  });

  it('ignores X-Forwarded-For from clients that are not trusted proxies', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 9; i++) {
      const res = await login('ania-nie-istnieje', 'wrong-password', {
        remote: '198.51.100.20',
        headers: { 'x-forwarded-for': `192.0.2.${i}` },
      });
      codes.push(res.statusCode);
    }
    expect(codes[8]).toBe(429);
  });
});

describe('sessions', () => {
  let adminCookie: string;
  beforeAll(async () => {
    adminCookie = cookieFrom(await login('admin', PASSWORD, { remote: '127.0.0.1' }));
    await createUser('ola', 'haslo-oli-1', adminCookie);
  });

  it('stops working immediately after logout', async () => {
    const cookie = cookieFrom(await login('ola', 'haslo-oli-1', { remote: '127.0.0.1' }));
    expect((await call('GET', '/api/auth/me', { cookie })).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/logout', { cookie })).statusCode).toBe(200);
    expect((await call('GET', '/api/auth/me', { cookie })).statusCode).toBe(401);
  });

  it('revokes other sessions immediately on password change, keeping the current one', async () => {
    const current = cookieFrom(await login('ola', 'haslo-oli-1', { remote: '127.0.0.1' }));
    const stolen = cookieFrom(await login('ola', 'haslo-oli-1', { remote: '127.0.0.2' }));
    expect((await call('GET', '/api/auth/me', { cookie: stolen })).statusCode).toBe(200); // cached
    const res = await call('POST', '/api/auth/password', {
      cookie: current,
      body: { currentPassword: 'haslo-oli-1', newPassword: 'haslo-oli-2' },
    });
    expect(res.statusCode).toBe(200);
    expect((await call('GET', '/api/auth/me', { cookie: stolen })).statusCode).toBe(401);
    expect((await call('GET', '/api/auth/me', { cookie: current })).statusCode).toBe(200);
  });

  it('throttles guessing the current password with a session', async () => {
    const cookie = cookieFrom(await login('ola', 'haslo-oli-2', { remote: '127.0.0.1' }));
    const codes: number[] = [];
    for (let i = 0; i < 9; i++) {
      const res = await call('POST', '/api/auth/password', {
        cookie,
        body: { currentPassword: `guess-${i}-xx`, newPassword: 'haslo-oli-3' },
      });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 8).every((c) => c === 400)).toBe(true);
    expect(codes[8]).toBe(429);
  });

  it('marks the cookie Secure when the proxy reports HTTPS', async () => {
    const res = await login('admin', PASSWORD, { remote: '127.0.0.1', headers: { 'x-forwarded-proto': 'https' } });
    expect(res.cookies.find((c) => c.name === 'ba_session')?.secure).toBe(true);
    const plain = await login('admin', PASSWORD, { remote: '127.0.0.1' });
    expect(plain.cookies.find((c) => c.name === 'ba_session')?.secure).toBeFalsy();
  });
});

describe('passwords', () => {
  it('rejects example passwords from the docs', () => {
    expect(validatePassword('zmien-mnie-od-razu')).toMatch(/przykładem/);
    expect(validatePassword('Change-Me-Now')).toMatch(/przykładem/);
    expect(validatePassword('naprawde-tajne-haslo')).toBeNull();
  });

  it('upgrades hashes made with old scrypt parameters on login', async () => {
    const salt = randomBytes(16);
    const old = scryptSync('stare-haslo-1', salt, 64, { N: 16384, r: 8, p: 1 });
    const legacy = ['scrypt', 16384, 8, 1, salt.toString('base64'), old.toString('base64')].join('$');
    expect(needsRehash(legacy)).toBe(true);
    expect(needsRehash(await hashPassword('x'))).toBe(false);
    built.ctx.db.run(
      "INSERT INTO users (username, password_hash, role, created_at) VALUES ('legacy', ?, 'user', ?)",
      legacy,
      Date.now(),
    );
    expect((await login('legacy', 'stare-haslo-1', { remote: '127.0.0.1' })).statusCode).toBe(200);
    const row = built.ctx.db.get<{ password_hash: string }>("SELECT password_hash FROM users WHERE username = 'legacy'")!;
    expect(row.password_hash).not.toBe(legacy);
    expect(needsRehash(row.password_hash)).toBe(false);
    expect((await login('legacy', 'stare-haslo-1', { remote: '127.0.0.1' })).statusCode).toBe(200);
  });

  it('does not create the first admin with an example password', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-audio-sec2-'));
    try {
      const other = await buildApp(
        loadConfig({
          musicDir: FIXTURES,
          configDir: path.join(dir, 'config'),
          cacheDir: path.join(dir, 'cache'),
          webDir: path.join(dir, 'no-web'),
          adminPassword: 'zmien-mnie-od-razu',
          logLevel: 'silent',
        }),
        { logger: false },
      );
      await other.app.ready();
      expect(other.ctx.db.get<{ n: number }>('SELECT count(*) AS n FROM users')!.n).toBe(0);
      await other.app.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('symlinks', () => {
  let adminCookie: string;
  beforeAll(async () => {
    adminCookie = cookieFrom(await login('admin', PASSWORD, { remote: '127.0.0.1' }));
  });

  it('never indexes files reached through symlinks pointing outside the library', async () => {
    const paths = built.ctx.db.all<{ rel_path: string }>('SELECT rel_path FROM tracks').map((r) => r.rel_path);
    expect(paths.some((p) => p.startsWith('Leak/'))).toBe(false);
    expect(paths).not.toContain('Relax/leaked.flac');
    expect(paths).toContain('Focus/rain-link.mp3'); // a symlink inside the library is fine
  });

  it('hides escaping symlinks in the directory browser', async () => {
    const root = (await call('GET', '/api/admin/dirs', { cookie: adminCookie })).json();
    expect(root.dirs.map((d: { name: string }) => d.name)).not.toContain('Leak');
    expect((await call('GET', '/api/admin/dirs?path=Leak', { cookie: adminCookie })).statusCode).toBe(404);
  });

  it('refuses to stream a track whose file became an escaping symlink', async () => {
    const id = built.ctx.db.get<{ id: number }>("SELECT id FROM tracks WHERE rel_path = 'Focus/rain-link.mp3'")!.id;
    expect((await call('GET', `/api/tracks/${id}/stream`, { cookie: adminCookie })).statusCode).toBe(200);
    const link = path.join(tmp, 'music/Focus/rain-link.mp3');
    fs.rmSync(link);
    fs.symlinkSync(path.join(tmp, 'outside/secret.flac'), link);
    expect((await call('GET', `/api/tracks/${id}/stream`, { cookie: adminCookie })).statusCode).toBe(404);
    const details = (await call('GET', `/api/tracks/${id}/details`, { cookie: adminCookie })).json();
    expect(details.format).toBeUndefined();
  });
});

describe('responses', () => {
  let cookie: string;
  beforeAll(async () => {
    cookie = cookieFrom(await login('admin', PASSWORD, { remote: '127.0.0.1' }));
  });

  it('sends hardening headers, HSTS only over HTTPS', async () => {
    const res = await call('GET', '/api/health');
    expect(res.headers['permissions-policy']).toContain('camera=()');
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(res.headers['strict-transport-security']).toBeUndefined();
    const https = await call('GET', '/api/health', { headers: { 'x-forwarded-proto': 'https' } });
    expect(https.headers['strict-transport-security']).toBe('max-age=31536000');
    // A client that is not a trusted proxy cannot claim HTTPS.
    const spoof = await call('GET', '/api/health', { remote: CLIENT, headers: { 'x-forwarded-proto': 'https' } });
    expect(spoof.headers['strict-transport-security']).toBeUndefined();
  });

  it('does not leak parser error details', async () => {
    const id = built.ctx.db.get<{ id: number }>("SELECT id FROM tracks WHERE rel_path = 'Focus/broken.flac'")!.id;
    const d = (await call('GET', `/api/tracks/${id}/details`, { cookie })).json();
    expect(d.error).toBe('Nie udało się odczytać metadanych pliku');
  });
});
