import fs from 'node:fs/promises';
import path from 'node:path';
import type { Db } from '../db/db.ts';

export interface BackupInfo {
  name: string;
  size: number;
  createdAt: number;
}

type BackupLogger = { info: (o: object | string, m?: string) => void; error: (o: object | string, m?: string) => void };

const NAME_RE = /^brain-audio-\d{8}-\d{6}\.sqlite$/;

/** Consistent online backups via `VACUUM INTO`, with daily scheduling and rotation. */
export class Backups {
  readonly dir: string;
  private timer: NodeJS.Timeout | null = null;

  private readonly db: Db;
  private readonly keep: number;
  private readonly log: BackupLogger;

  constructor(db: Db, configDir: string, keep: number, log: BackupLogger) {
    this.db = db;
    this.keep = keep;
    this.log = log;
    this.dir = path.join(configDir, 'backups');
  }

  isValidName(name: string): boolean {
    return NAME_RE.test(name);
  }

  async list(): Promise<BackupInfo[]> {
    let names: string[] = [];
    try {
      names = (await fs.readdir(this.dir)).filter((n) => NAME_RE.test(n));
    } catch {
      return [];
    }
    const infos = await Promise.all(
      names.map(async (name) => {
        const st = await fs.stat(path.join(this.dir, name));
        return { name, size: st.size, createdAt: Math.floor(st.mtimeMs) };
      }),
    );
    return infos.sort((a, b) => b.name.localeCompare(a.name));
  }

  async create(): Promise<BackupInfo> {
    await fs.mkdir(this.dir, { recursive: true });
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const name = `brain-audio-${stamp}.sqlite`;
    const file = path.join(this.dir, name);
    await fs.rm(file, { force: true });
    this.db.raw.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
    this.db.setSetting('last_backup_at', String(Date.now()));
    await this.rotate();
    const st = await fs.stat(file);
    this.log.info({ file }, 'Database backup created');
    return { name, size: st.size, createdAt: Math.floor(st.mtimeMs) };
  }

  private async rotate(): Promise<void> {
    if (this.keep <= 0) return;
    const all = await this.list();
    for (const b of all.slice(this.keep)) await fs.rm(path.join(this.dir, b.name), { force: true });
  }

  /** Creates a backup whenever the last one is older than 24h; checked hourly. */
  schedule(): void {
    const check = async () => {
      const last = Number(this.db.getSetting('last_backup_at') ?? 0);
      if (Date.now() - last < 24 * 3_600_000) return;
      try {
        await this.create();
      } catch (err) {
        this.log.error({ err }, 'Scheduled backup failed');
      }
    };
    setTimeout(() => void check(), 60_000).unref();
    this.timer = setInterval(() => void check(), 3_600_000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
