import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

// OWASP-equivalent scrypt setting (N=2^15, r=8, p=3): 32 MiB per hash. The 2^17/p=1 variant
// needs 128 MiB per hash, which login attempts could multiply into memory pressure on a small NAS.
const N = 32768;
const r = 8;
const p = 3;
const KEYLEN = 64;
const MAXMEM = 64 * 1024 * 1024;

function scryptAsync(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** Format: scrypt$N$r$p$saltB64$hashB64 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEYLEN, { N, r, p, maxmem: MAXMEM });
  return ['scrypt', N, r, p, salt.toString('base64'), hash.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, rr, pp, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scryptAsync(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(rr),
    p: Number(pp),
    maxmem: MAXMEM,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** True when a stored hash uses other parameters than the current ones (re-hash on next login). */
export function needsRehash(stored: string): boolean {
  const parts = stored.split('$');
  return parts[0] !== 'scrypt' || Number(parts[1]) !== N || Number(parts[2]) !== r || Number(parts[3]) !== p;
}

/** Example values from this repository's compose files and docs — never accept them as real passwords. */
const PLACEHOLDER_PASSWORDS = new Set(['zmien-mnie-od-razu', 'change-me-now', 'change-me', 'changeme']);

export function isPlaceholderPassword(password: string): boolean {
  return PLACEHOLDER_PASSWORDS.has(password.trim().toLowerCase());
}

export function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string') return 'Hasło jest wymagane';
  if (password.length < 8) return 'Hasło musi mieć co najmniej 8 znaków';
  if (password.length > 200) return 'Hasło jest za długie';
  if (isPlaceholderPassword(password)) return 'To hasło jest przykładem z dokumentacji — wybierz inne';
  return null;
}

export function validateUsername(username: unknown): string | null {
  if (typeof username !== 'string') return 'Nazwa użytkownika jest wymagana';
  if (!/^[\p{L}\p{N}._-]{2,40}$/u.test(username)) {
    return 'Nazwa użytkownika: 2–40 znaków, litery, cyfry, kropka, myślnik, podkreślnik';
  }
  return null;
}
