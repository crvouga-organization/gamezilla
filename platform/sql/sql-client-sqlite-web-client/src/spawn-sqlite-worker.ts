import {
  hasWorkers,
  startWorker,
} from '@platform/browser-client/web-tab-workers';
import type { SqliteWorkerHandle } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';
import { SQLITE_WORKER_URL } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-url';
import type { WarmFailure } from './sqlite-worker-slot';
import { createSqliteWorkerSlot } from './sqlite-worker-slot';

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
