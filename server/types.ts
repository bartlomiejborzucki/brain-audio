import type { Config } from './config.ts';
import type { Db } from './db/db.ts';
import type { Scanner } from './scanner/scanner.ts';
import type { Backups } from './backup/backup.ts';

export interface SessionUser {
  id: number;
  username: string;
  role: 'admin' | 'user';
}

export interface AppContext {
  config: Config;
  db: Db;
  scanner: Scanner;
  backups: Backups;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

export class HttpError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const notFound = (what = 'Nie znaleziono') => new HttpError(404, what);
export const badRequest = (msg: string) => new HttpError(400, msg);
