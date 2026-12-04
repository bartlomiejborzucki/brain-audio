import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFile, selectCover } from 'music-metadata';
import type { Db } from '../db/db.ts';
import { realPathInRoot, resolveInRoot } from '../util/paths.ts';

const FOLDER_IMAGES = ['cover', 'folder', 'front', 'album', 'artwork'];
const IMAGE_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

export interface CoverFile {
  file: string;
  mime: string;
}

interface TrackForCover {
  id: number;
  rel_path: string;
  dir: string;
  mtime: number;
  has_cover: number | null;
}

/**
 * Returns a cached cover image for a track. Embedded artwork is extracted once into the
 * cache dir; otherwise a cover/folder image from the track directory is used.
 */
export class Covers {
  private inflight = new Map<number, Promise<CoverFile | null>>();
  private dirImageCache = new Map<string, string | null>();

  private readonly db: Db;
  private readonly musicDir: string;
  private readonly cacheDir: string;

  constructor(db: Db, musicDir: string, cacheDir: string) {
    this.db = db;
    this.musicDir = musicDir;
    this.cacheDir = cacheDir;
  }

  clearDirCache(): void {
    this.dirImageCache.clear();
  }

  get(trackId: number): Promise<CoverFile | null> {
    let p = this.inflight.get(trackId);
    if (!p) {
      p = this.load(trackId).finally(() => this.inflight.delete(trackId));
      this.inflight.set(trackId, p);
    }
    return p;
  }

  private async load(trackId: number): Promise<CoverFile | null> {
    const t = this.db.get<TrackForCover>('SELECT id, rel_path, dir, mtime, has_cover FROM tracks WHERE id = ?', trackId);
    if (!t) return null;
    const dir = path.join(this.cacheDir, 'covers', String(t.id % 256));
    const base = `${t.id}-${t.mtime}`;

    if (t.has_cover !== 0) {
      for (const ext of ['.jpg', '.png', '.webp', '.gif']) {
        const f = path.join(dir, base + ext);
        try {
          await fs.access(f);
          return { file: f, mime: IMAGE_EXT[ext] ?? 'image/gif' };
        } catch {
          /* not cached */
        }
      }
      try {
        const abs = await realPathInRoot(this.musicDir, resolveInRoot(this.musicDir, t.rel_path));
        if (!abs) return null;
        const meta = await parseFile(abs, { duration: false });
        const pic = selectCover(meta.common.picture);
        if (pic && pic.data.length > 0) {
          const mime = pic.format.toLowerCase().startsWith('image/') ? pic.format.toLowerCase() : `image/${pic.format.toLowerCase()}`;
          const ext = MIME_EXT[mime] ?? '.jpg';
          await fs.mkdir(dir, { recursive: true });
          const f = path.join(dir, base + ext);
          const tmp = `${f}.${process.pid}.tmp`;
          await fs.writeFile(tmp, pic.data);
          await fs.rename(tmp, f);
          this.db.run('UPDATE tracks SET has_cover = 1 WHERE id = ?', t.id);
          return { file: f, mime: IMAGE_EXT[ext] ?? mime };
        }
      } catch {
        /* unreadable -> fall through to folder image */
      }
      this.db.run('UPDATE tracks SET has_cover = 0 WHERE id = ?', t.id);
    }

    const folderImage = await this.findDirImage(t.dir);
    if (folderImage) return { file: folderImage, mime: IMAGE_EXT[path.extname(folderImage).toLowerCase()] };
    return null;
  }

  private async findDirImage(relDir: string): Promise<string | null> {
    if (this.dirImageCache.has(relDir)) return this.dirImageCache.get(relDir)!;
    let found: string | null = null;
    try {
      const abs = await realPathInRoot(this.musicDir, resolveInRoot(this.musicDir, relDir));
      if (abs) {
        const entries = await fs.readdir(abs);
        const images = entries.filter((e) => IMAGE_EXT[path.extname(e).toLowerCase()]);
        const preferred = images.find((e) => FOLDER_IMAGES.includes(path.parse(e).name.toLowerCase()));
        const pick = preferred ?? (images.length === 1 ? images[0] : undefined);
        // The image itself may be a symlink too.
        if (pick) found = await realPathInRoot(this.musicDir, path.join(abs, pick));
      }
    } catch {
      found = null;
    }
    if (this.dirImageCache.size > 20_000) this.dirImageCache.clear();
    this.dirImageCache.set(relDir, found);
    return found;
  }
}
