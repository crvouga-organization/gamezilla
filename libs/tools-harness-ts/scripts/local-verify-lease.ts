// @io-wall-ok filesystem process
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { VerifyLease } from './local-verify-queue';

function isSqliteBusy(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'SQLITE_BUSY'
  );
}

export function openLocalVerifyLease(path: string): VerifyLease {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true });
  db.run('PRAGMA busy_timeout=0');
  return {
    tryAcquire() {
      try {
        db.run('BEGIN EXCLUSIVE');
        return true;
      } catch (error) {
        if (isSqliteBusy(error)) return false;
        throw error;
      }
    },
    close() {
      db.close();
    },
  };
}

export function withTimedLeases<T>(
  path: string,
  now: number,
  work: (
    held: ReadonlySet<string>,
    hold: (key: string, ms: number) => void
  ) => T
): T {
  const db = new Database(path, { create: true });
  try {
    db.run('PRAGMA busy_timeout=500');
    db.run(
      'CREATE TABLE IF NOT EXISTS holds (key TEXT PRIMARY KEY, expires INTEGER NOT NULL)'
    );
    return db
      .transaction(() => {
        db.run('DELETE FROM holds WHERE expires <= ?', [now]);
        const held = new Set(
          db
            .query<{ key: string }, []>('SELECT key FROM holds')
            .all()
            .map((row) => row.key)
        );
        const hold = (key: string, ms: number) =>
          db.run('INSERT OR REPLACE INTO holds VALUES (?,?)', [key, now + ms]);
        return work(held, hold);
      })
      .immediate();
  } finally {
    db.close();
  }
}
