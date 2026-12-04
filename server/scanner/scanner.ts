import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import type { Db } from '../db/db.ts';
import { refreshFts } from '../search.ts';
import { AUDIO_MIME, isIgnoredName, isInside, realRoot } from '../util/paths.ts';

export interface ScanStatus {
  running: boolean;
  startedAt: number | null;
  finishedAt: number | null;
  phase: 'idle' | 'walking' | 'reading' | 'finishing';
  filesSeen: number;
  toRead: number;
  read: number;
  added: number;
  updated: number;
  missing: number;
  purged: number;
  errors: number;
  lastError: string | null;
  durationMs: number | null;
}

interface Logger {
  info: (obj: object | string, msg?: string) => void;
  warn: (obj: object | string, msg?: string) => void;
  error: (obj: object | string, msg?: string) => void;
}

interface Existing {
  id: number;
  size: number;
  mtime: number;
  missing_since: number | null;
}

interface FileInfo {
  rel: string;
  abs: string;
  size: number;
  mtime: number;
}

interface ParsedTrack extends FileInfo {
  meta: TrackMeta;
  error: string | null;
}

export interface TrackMeta {
  title: string | null;
  artist: string | null;
  album: string | null;
  albumArtist: string | null;
  genre: string | null;
  year: number | null;
  trackNo: number | null;
  discNo: number | null;
  duration: number | null;
  codec: string | null;
  container: string | null;
  sampleRate: number | null;
  bitDepth: number | null;
  bitrate: number | null;
  channels: number | null;
  lossless: boolean | null;
}

const CONCURRENCY = 4;
const BATCH = 100;

export async function readMeta(abs: string): Promise<TrackMeta> {
  const m = await parseFile(abs, { duration: false, skipCovers: true });
  const c = m.common;
  const f = m.format;
  const clean = (s: string | undefined | null) => {
    const v = s?.replaceAll('\0', '').trim();
    return v ? v : null;
  };
  return {
    title: clean(c.title),
    artist: clean(c.artist) ?? clean(c.artists?.join(', ')),
    album: clean(c.album),
    albumArtist: clean(c.albumArtist),
    genre: clean(c.genres?.join(', ')),
    year: c.year ?? null,
    trackNo: c.trackNumber ?? null,
    discNo: c.discNumber ?? null,
    duration: f.duration ?? null,
    codec: clean(f.codec),
    container: clean(f.container),
    sampleRate: f.sampleRate ?? null,
    bitDepth: f.bitsPerSample ?? null,
    bitrate: f.bitrate ? Math.round(f.bitrate) : null,
    channels: f.numberOfChannels ?? null,
    lossless: f.lossless ?? null,
  };
}

const emptyStatus = (): ScanStatus => ({
  running: false,
  startedAt: null,
  finishedAt: null,
  phase: 'idle',
  filesSeen: 0,
  toRead: 0,
  read: 0,
  added: 0,
  updated: 0,
  missing: 0,
  purged: 0,
  errors: 0,
  lastError: null,
  durationMs: null,
});

export class Scanner {
  status: ScanStatus = emptyStatus();
  private current: Promise<ScanStatus> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private listeners = new Set<() => void>();

  private readonly db: Db;
  private readonly musicDir: string;
  private readonly log: Logger;
  private readonly missingPurgeDays: number;

  constructor(db: Db, musicDir: string, log: Logger, missingPurgeDays = 30) {
    this.db = db;
    this.musicDir = musicDir;
    this.log = log;
    this.missingPurgeDays = missingPurgeDays;
  }

  /** Called after every finished scan (e.g. to invalidate caches). */
  onFinish(fn: () => void): void {
    this.listeners.add(fn);
  }

  start(): Promise<ScanStatus> {
    if (this.current) return this.current;
    this.current = this.run().finally(() => {
      this.current = null;
    });
    return this.current;
  }

  schedule(intervalMin: number): void {
    if (this.timer) clearInterval(this.timer);
    if (intervalMin > 0) {
      this.timer = setInterval(() => void this.start(), intervalMin * 60_000);
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async run(): Promise<ScanStatus> {
    const s: ScanStatus = { ...emptyStatus(), running: true, startedAt: Date.now(), phase: 'walking' };
    this.status = s;
    try {
      await fs.access(this.musicDir);
    } catch {
      s.running = false;
      s.phase = 'idle';
      s.finishedAt = Date.now();
      s.lastError = `Katalog muzyki ${this.musicDir} jest niedostępny`;
      this.log.error(s.lastError);
      return s;
    }

    try {
      const existing = new Map<string, Existing>();
      for (const row of this.db.all<Existing & { rel_path: string }>(
        'SELECT id, rel_path, size, mtime, missing_since FROM tracks',
      )) {
        existing.set(row.rel_path, row);
      }

      const seen = new Set<string>();
      const toRead: FileInfo[] = [];
      const revived: number[] = [];

      const rootReal = await realRoot(this.musicDir);
      for await (const file of this.walk(this.musicDir, '', new Set(), rootReal)) {
        s.filesSeen++;
        seen.add(file.rel);
        const prev = existing.get(file.rel);
        if (prev && prev.size === file.size && prev.mtime === file.mtime) {
          if (prev.missing_since !== null) revived.push(prev.id);
        } else {
          toRead.push(file);
        }
      }

      if (revived.length) {
        this.db.tx(() => {
          for (const id of revived) this.db.run('UPDATE tracks SET missing_since = NULL WHERE id = ?', id);
        });
      }

      s.phase = 'reading';
      s.toRead = toRead.length;
      let batch: ParsedTrack[] = [];
      let idx = 0;
      const worker = async () => {
        while (idx < toRead.length) {
          const file = toRead[idx++];
          let meta: TrackMeta | null = null;
          let error: string | null = null;
          try {
            meta = await readMeta(file.abs);
          } catch (err) {
            error = err instanceof Error ? err.message : String(err);
            s.errors++;
            s.lastError = `${file.rel}: ${error}`;
          }
          s.read++;
          batch.push({ ...file, meta: meta ?? emptyMeta(), error });
          if (batch.length >= BATCH) {
            const b = batch;
            batch = [];
            this.save(b, existing);
          }
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      if (batch.length) this.save(batch, existing);

      s.phase = 'finishing';
      const now = Date.now();
      const gone: number[] = [];
      for (const [rel, row] of existing) {
        if (!seen.has(rel) && row.missing_since === null) gone.push(row.id);
      }
      const purgeBefore = now - this.missingPurgeDays * 86_400_000;
      this.db.tx(() => {
        for (const id of gone) this.db.run('UPDATE tracks SET missing_since = ? WHERE id = ?', now, id);
        const purged = this.db.all<{ id: number }>(
          'SELECT id FROM tracks WHERE missing_since IS NOT NULL AND missing_since < ?',
          purgeBefore,
        );
        for (const { id } of purged) {
          this.db.run('DELETE FROM tracks_fts WHERE rowid = ?', id);
          this.db.run('DELETE FROM tracks WHERE id = ?', id);
        }
        s.purged = purged.length;
      });
      s.missing = gone.length;
    } catch (err) {
      s.errors++;
      s.lastError = err instanceof Error ? err.message : String(err);
      this.log.error({ err }, 'Library scan failed');
    } finally {
      s.running = false;
      s.phase = 'idle';
      s.finishedAt = Date.now();
      s.durationMs = s.finishedAt - (s.startedAt ?? s.finishedAt);
    }
    this.log.info(
      { seen: s.filesSeen, added: s.added, updated: s.updated, missing: s.missing, errors: s.errors, ms: s.durationMs },
      'Library scan finished',
    );
    for (const fn of this.listeners) fn();
    return s;
  }

  private save(batch: ParsedTrack[], existing: Map<string, Existing>): void {
    const now = Date.now();
    const ids: number[] = [];
    this.db.tx(() => {
      for (const t of batch) {
        const m = t.meta;
        const dir = path.posix.dirname(t.rel) === '.' ? '' : path.posix.dirname(t.rel);
        const filename = path.posix.basename(t.rel);
        const title = m.title ?? filename.replace(/\.[^.]+$/, '');
        const values = [
          dir, filename, t.size, t.mtime, title, m.artist, m.album, m.albumArtist, m.genre, m.year, m.trackNo,
          m.discNo, m.duration, m.codec, m.container, m.sampleRate, m.bitDepth, m.bitrate, m.channels,
          m.lossless === null ? null : m.lossless ? 1 : 0, t.error, now,
        ] as const;
        const prev = existing.get(t.rel);
        if (prev) {
          this.db.run(
            `UPDATE tracks SET dir=?, filename=?, size=?, mtime=?, title=?, artist=?, album=?, album_artist=?, genre=?,
               year=?, track_no=?, disc_no=?, duration=?, codec=?, container=?, sample_rate=?, bit_depth=?, bitrate=?,
               channels=?, lossless=?, meta_error=?, scanned_at=?, has_cover=NULL, missing_since=NULL
             WHERE id=?`,
            ...values,
            prev.id,
          );
          prev.size = t.size;
          prev.mtime = t.mtime;
          prev.missing_since = null;
          ids.push(prev.id);
          this.status.updated++;
        } else {
          const res = this.db.run(
            `INSERT INTO tracks (dir, filename, size, mtime, title, artist, album, album_artist, genre, year, track_no,
               disc_no, duration, codec, container, sample_rate, bit_depth, bitrate, channels, lossless, meta_error,
               scanned_at, rel_path, added_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            ...values,
            t.rel,
            now,
          );
          const id = Number(res.lastInsertRowid);
          existing.set(t.rel, { id, size: t.size, mtime: t.mtime, missing_since: null });
          ids.push(id);
          this.status.added++;
        }
      }
      refreshFts(this.db, ids);
    });
  }

  /**
   * Walks the library following symlinks, but only while their targets stay inside the (real)
   * music root — a link to /config, /etc or another mount must not end up streamable.
   */
  private async *walk(abs: string, rel: string, visited: Set<string>, rootReal: string): AsyncGenerator<FileInfo> {
    let real: string;
    try {
      real = await fs.realpath(abs);
    } catch {
      return;
    }
    if (!isInside(rootReal, real)) {
      this.log.warn({ dir: rel }, 'Skipping symlink that points outside the music directory');
      return;
    }
    if (visited.has(real)) return; // symlink loop guard
    visited.add(real);

    let dir: import('node:fs').Dir;
    try {
      dir = await fs.opendir(abs);
    } catch (err) {
      this.log.warn({ err, dir: rel }, 'Cannot open directory');
      return;
    }
    const subdirs: string[] = [];
    for await (const ent of dir) {
      if (isIgnoredName(ent.name)) continue;
      const childAbs = path.join(abs, ent.name);
      const childRel = rel ? `${rel}/${ent.name}` : ent.name;
      let isDir = ent.isDirectory();
      let isFile = ent.isFile();
      if (ent.isSymbolicLink()) {
        try {
          const st = await fs.stat(childAbs);
          isDir = st.isDirectory();
          isFile = st.isFile();
          // Directories are checked when walked; files right here.
          if (isFile && !isInside(rootReal, await fs.realpath(childAbs))) {
            this.log.warn({ file: childRel }, 'Skipping symlink that points outside the music directory');
            continue;
          }
        } catch {
          continue;
        }
      }
      if (isDir) {
        subdirs.push(ent.name);
      } else if (isFile && AUDIO_MIME[path.extname(ent.name).toLowerCase()]) {
        try {
          const st = await fs.stat(childAbs);
          yield { rel: childRel, abs: childAbs, size: st.size, mtime: Math.floor(st.mtimeMs) };
        } catch {
          // file vanished mid-scan
        }
      }
    }
    subdirs.sort();
    for (const name of subdirs) {
      yield* this.walk(path.join(abs, name), rel ? `${rel}/${name}` : name, visited, rootReal);
    }
  }
}

function emptyMeta(): TrackMeta {
  return {
    title: null, artist: null, album: null, albumArtist: null, genre: null, year: null, trackNo: null, discNo: null,
    duration: null, codec: null, container: null, sampleRate: null, bitDepth: null, bitrate: null, channels: null,
    lossless: null,
  };
}
