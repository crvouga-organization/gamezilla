// @io-wall-ok filesystem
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
