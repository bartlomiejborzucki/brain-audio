import type { Db } from './db/db.ts';

/** Folds text for matching: lower case, strips diacritics incl. letters NFKD cannot split (ł, ø, ß...). */
export function fold(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[łŁ]/g, 'l')
    .replace(/[øØ]/g, 'o')
    .replace(/ß/g, 'ss')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

/** Rebuilds FTS rows for the given track ids (call inside a transaction for batches). */
export function refreshFts(db: Db, ids: number[]): void {
  for (const id of ids) {
    db.run('DELETE FROM tracks_fts WHERE rowid = ?', id);
    const t = db.get<{ title: string; artist: string; album: string; genre: string; rel_path: string }>(
      'SELECT title, artist, album, genre, rel_path FROM tracks WHERE id = ?',
      id,
    );
    if (!t) continue;
    const tags =
      db.get<{ names: string | null }>(
        `SELECT group_concat(g.name, ' ') AS names FROM track_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.track_id = ?`,
        id,
      )?.names ?? '';
    db.run(
      'INSERT INTO tracks_fts (rowid, title, artist, album, genre, path, tags) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id,
      fold(t.title ?? ''),
      fold(t.artist ?? ''),
      fold(t.album ?? ''),
      fold(t.genre ?? ''),
      fold(t.rel_path.replace(/[/_.-]+/g, ' ')),
      fold(tags),
    );
  }
}

/** Converts free user text into a safe FTS5 prefix query: each word quoted and prefixed. */
export function ftsQuery(input: string): string | null {
  const words = fold(input)
    .split(/[\s"'`*^():+\-]+/u)
    .map((w) => w.trim())
    .filter(Boolean)
    .slice(0, 8);
  if (words.length === 0) return null;
  return words.map((w) => `"${w.replaceAll('"', '')}"*`).join(' ');
}
