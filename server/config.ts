import path from 'node:path';

function str(name: string, fallback: string): string {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

function int(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) throw new Error(`Env ${name} must be an integer, got "${v}"`);
  return n;
}

function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

/** Proxy addresses trusted by `TRUST_PROXY=true`: loopback, link-local and private networks. */
export const PRIVATE_PROXIES = 'loopback,linklocal,uniquelocal';

/**
 * TRUST_PROXY → Fastify `trustProxy`. Fastify's own `true` trusts *every* hop and takes the client
 * address from the left-most X-Forwarded-For entry — a value the client writes itself, which
 * would let anyone dodge the login limiter. So `true` here means "trust proxies on loopback,
 * link-local and private networks" (a reverse proxy on the NAS reaches the container from the
 * Docker bridge); the client address is then the first public hop. Any other value is a
 * comma-separated list of trusted proxy IPs/CIDRs (e.g. `127.0.0.1,172.16.0.0/12`).
 */
export function parseTrustProxy(raw: string | undefined): false | string {
  const v = (raw ?? '').trim();
  const lower = v.toLowerCase();
  if (['', '0', 'false', 'no', 'off'].includes(lower)) return false;
  if (['1', 'true', 'yes', 'on'].includes(lower)) return PRIVATE_PROXIES;
  return v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(',');
}

export interface Config {
  port: number;
  host: string;
  musicDir: string;
  configDir: string;
  cacheDir: string;
  webDir: string;
  adminUsername: string;
  adminPassword: string;
  scanIntervalMin: number;
  scanOnStart: boolean;
  backupKeep: number;
  trustProxy: false | string;
  cookieSecure: 'auto' | boolean;
  sessionDays: number;
  missingPurgeDays: number;
  logLevel: string;
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const secure = str('COOKIE_SECURE', 'auto').toLowerCase();
  const root = path.resolve(import.meta.dirname, '..');
  return {
    port: int('PORT', 3000),
    host: str('HOST', '0.0.0.0'),
    musicDir: path.resolve(str('MUSIC_DIR', path.join(root, 'data/music'))),
    configDir: path.resolve(str('CONFIG_DIR', path.join(root, 'data/config'))),
    cacheDir: path.resolve(str('CACHE_DIR', path.join(root, 'data/cache'))),
    webDir: path.resolve(str('WEB_DIR', path.join(root, 'dist/web'))),
    adminUsername: str('ADMIN_USERNAME', 'admin'),
    adminPassword: str('ADMIN_PASSWORD', ''),
    scanIntervalMin: int('SCAN_INTERVAL_MIN', 60),
    scanOnStart: bool('SCAN_ON_START', true),
    backupKeep: int('BACKUP_KEEP', 7),
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    cookieSecure: secure === 'auto' ? 'auto' : ['1', 'true', 'yes', 'on'].includes(secure),
    sessionDays: int('SESSION_DAYS', 30),
    missingPurgeDays: int('MISSING_PURGE_DAYS', 30),
    logLevel: str('LOG_LEVEL', 'info'),
    ...overrides,
  };
}
