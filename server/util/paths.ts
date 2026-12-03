import path from 'node:path';
import { badRequest } from '../types.ts';

/** Normalizes a library-relative path: forward slashes, no leading/trailing slash, no `..`. */
export function normalizeRel(rel: string): string {
  const parts = rel
    .replaceAll('\\', '/')
    .split('/')
    .filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..')) throw badRequest('Nieprawidłowa ścieżka');
  return parts.join('/');
}

/** Resolves a relative path inside root and guarantees it cannot escape it. */
export function resolveInRoot(root: string, rel: string): string {
  const abs = path.resolve(root, normalizeRel(rel));
  if (abs !== root && !abs.startsWith(root + path.sep)) throw badRequest('Nieprawidłowa ścieżka');
  return abs;
}

/**
 * Bounds for an index range scan of all rel_paths under `dir`:
 * rel_path >= 'dir/' AND rel_path < 'dir0' ('0' is the code point right after '/').
 * Returns null for the root directory (= everything).
 */
export function dirRange(dir: string): [string, string] | null {
  if (dir === '') return null;
  return [`${dir}/`, `${dir}0`];
}

/** SQL condition + params selecting tracks that live under any of `dirs`. */
export function dirsCondition(dirs: string[], column = 't.rel_path'): { sql: string; params: string[] } {
  if (dirs.length === 0) return { sql: '0', params: [] };
  const params: string[] = [];
  const parts: string[] = [];
  for (const d of dirs) {
    const r = dirRange(d);
    if (!r) return { sql: '1', params: [] };
    parts.push(`(${column} >= ? AND ${column} < ?)`);
    params.push(r[0], r[1]);
  }
  return { sql: `(${parts.join(' OR ')})`, params };
}

export const AUDIO_MIME: Record<string, string> = {
  '.flac': 'audio/flac',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.webm': 'audio/webm',
  '.wav': 'audio/wav',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
};

export const audioMime = (file: string) => AUDIO_MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

/** Directory names never descended into (Synology metadata, recycle bins, hidden dirs). */
export function isIgnoredName(name: string): boolean {
  return name.startsWith('.') || name.startsWith('@') || name.startsWith('#') || name === 'lost+found';
}
