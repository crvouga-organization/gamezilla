import {
  hasWorkers,
  startWorker,
} from '@platform/browser-client/web-tab-workers';
import { prepareProgramEarly } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-client';
import type { SqliteWorkerHandle } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';
import { SQLITE_WORKER_URL } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-url';

export type WarmFailure = { readonly error: unknown };

export type SqliteWorkerSlot = {
  warm: (program?: string) => WarmFailure | null;
  spawn: (dbName: string) => SqliteWorkerHandle;
  discard: () => void;
};

type WarmWorker = { readonly handle: SqliteWorkerHandle; failed: boolean };

export function createSqliteWorkerSlot(
  start: (name: string) => SqliteWorkerHandle
): SqliteWorkerSlot {
  let warmed = false;
  let warm: WarmWorker | null = null;

  const take = (): WarmWorker | null => {
    const entry = warm;
    warm = null;
    if (entry !== null) entry.handle.onerror = null;
    return entry;
  };

  return {
    warm: (program): WarmFailure | null => {
      if (warmed) return null;
      warmed = true;
      try {
        const entry: WarmWorker = { handle: start('sqlite'), failed: false };
        entry.handle.onerror = () => {
          entry.failed = true;
        };
        warm = entry;
        if (program !== undefined) prepareProgramEarly(entry.handle, program);
        return null;
      } catch (error: unknown) {
        return { error };
      }
    },
    spawn: (dbName) => {
      const entry = take();
      if (entry !== null && !entry.failed) return entry.handle;
      entry?.handle.terminate();
      return start(`sqlite:${dbName}`);
    },
    discard: () => {
      take()?.handle.terminate();
    },
  };
}

export const DEFAULT_SQLITE_WORKER_URL = SQLITE_WORKER_URL;

const defaultSlot = createSqliteWorkerSlot((name) =>
  startWorker(DEFAULT_SQLITE_WORKER_URL, name)
);

export function warmSqliteWorker(program?: string): WarmFailure | null {
  if (!hasWorkers()) return null;
  return defaultSlot.warm(program);
}

export function discardWarmSqliteWorker(): void {
  defaultSlot.discard();
}

export function spawnSqliteWorker(
  dbName: string,
  workerUrl = DEFAULT_SQLITE_WORKER_URL
): SqliteWorkerHandle {
  if (workerUrl === DEFAULT_SQLITE_WORKER_URL) return defaultSlot.spawn(dbName);
  return startWorker(workerUrl, `sqlite:${dbName}`);
}
