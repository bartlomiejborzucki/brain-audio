import path from 'node:path';
import type { Db } from '../db/db.ts';
import { audioMime, dirsCondition } from '../util/paths.ts';

/** Tracks that exist on disk and could be parsed. */
export const PLAYABLE = 't.missing_since IS NULL AND t.meta_error IS NULL';

export const TRACK_COLS = `t.id, t.rel_path, t.title, t.artist, t.album, t.genre, t.year, t.duration, t.codec,
  t.container, t.sample_rate, t.bit_depth, t.bitrate, t.channels, t.lossless, t.mtime, t.added_at, t.has_cover,
  r.stars, coalesce(r.favorite, 0) AS favorite`;

export interface TrackRow {
  id: number;
  rel_path: string;
  title: string | null;
  artist: string | null;
  album: string | null;
  genre: string | null;
  year: number | null;
  duration: number | null;
  codec: string | null;
  container: string | null;
  sample_rate: number | null;
  bit_depth: number | null;
  bitrate: number | null;
  channels: number | null;
  lossless: number | null;
  mtime: number;
  added_at: number;
  has_cover: number | null;
  stars: number | null;
  favorite: number;
}

export interface TagRef {
  id: number;
  name: string;
  color: string | null;
}

export function serializeTracks(db: Db, rows: TrackRow[]) {
  const tagsByTrack = new Map<number, TagRef[]>();
  if (rows.length) {
    const tagRows = db.all<TagRef & { track_id: number }>(
      `SELECT tt.track_id, g.id, g.name, g.color FROM track_tags tt JOIN tags g ON g.id = tt.tag_id
        WHERE tt.track_id IN (SELECT value FROM json_each(?)) ORDER BY g.name COLLATE NOCASE`,
      JSON.stringify(rows.map((r) => r.id)),
    );
    for (const t of tagRows) {
      let arr = tagsByTrack.get(t.track_id);
      if (!arr) tagsByTrack.set(t.track_id, (arr = []));
      arr.push({ id: t.id, name: t.name, color: t.color });
    }
  }
  return rows.map((r) => ({
    id: r.id,
    path: r.rel_path,
    title: r.title ?? path.posix.basename(r.rel_path),
    artist: r.artist,
    album: r.album,
    genre: r.genre,
    year: r.year,
    duration: r.duration,
    codec: r.codec,
    container: r.container,
    format: path.extname(r.rel_path).slice(1).toUpperCase(),
    mime: audioMime(r.rel_path),
    sampleRate: r.sample_rate,
    bitDepth: r.bit_depth,
    bitrate: r.bitrate,
    channels: r.channels,
    lossless: r.lossless === null ? null : !!r.lossless,
    addedAt: r.added_at,
    cover: `/api/tracks/${r.id}/cover?v=${r.mtime}`,
    stars: r.stars,
    favorite: !!r.favorite,
    tags: tagsByTrack.get(r.id) ?? [],
  }));
}

export type TrackDto = ReturnType<typeof serializeTracks>[number];

/** Fetches tracks by id preserving the given order. */
export function tracksByIds(db: Db, userId: number, ids: number[]): TrackDto[] {
  if (!ids.length) return [];
  const rows = db.all<TrackRow>(
    `SELECT ${TRACK_COLS} FROM tracks t LEFT JOIN ratings r ON r.track_id = t.id AND r.user_id = ?
      WHERE t.id IN (SELECT value FROM json_each(?))`,
    userId,
    JSON.stringify(ids),
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return serializeTracks(
    db,
    ids.map((id) => byId.get(id)).filter((r): r is TrackRow => !!r),
  );
}

export function listDirs(db: Db, listId: number): string[] {
  return db.all<{ rel_path: string }>('SELECT rel_path FROM list_dirs WHERE list_id = ?', listId).map((r) => r.rel_path);
}

export function groupDirs(db: Db, groupId: number): string[] {
  return db
    .all<{ rel_path: string }>(
      'SELECT DISTINCT d.rel_path FROM list_dirs d JOIN lists l ON l.id = d.list_id WHERE l.group_id = ?',
      groupId,
    )
    .map((r) => r.rel_path);
}

export { dirsCondition };
