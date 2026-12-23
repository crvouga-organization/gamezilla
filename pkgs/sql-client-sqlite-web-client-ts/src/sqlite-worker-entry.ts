// @io-wall-ok dynamic
import {
  isOpfsSahPoolSupported,
  OpfsSahPoolBackend,
} from '@pkgs/sql-client-sqlite-web-client-ts/opfs-sah-pool-backend';
import type { Sqlite3Static } from '@pkgs/sql-client-sqlite-web-shared-ts/oo1-sql-client';
import type { SqliteWorkerPort } from '@pkgs/sql-client-sqlite-web-shared-ts/protocol';
import type { SqliteWorkerBackend } from '@pkgs/sql-client-sqlite-web-shared-ts/sqlite-worker-host';
import { createSqliteWorkerHost } from '@pkgs/sql-client-sqlite-web-shared-ts/sqlite-worker-host';
import { attachInitializingSqliteWorkerHost } from '@pkgs/sql-client-sqlite-web-shared-ts/sqlite-worker-startup';
import { SQLITE_WORKER_API_CONFIG } from '@pkgs/sql-client-sqlite-web-shared-ts/sqlite-worker-url';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

function pickBackend(sqlite3: Sqlite3Static): SqliteWorkerBackend {
  if (isOpfsSahPoolSupported()) {
    return new OpfsSahPoolBackend(sqlite3);
  }
  throw new Error('Durable SQLite requires OPFS sync access handles');
}

const workerScope: SqliteWorkerPort = globalThis;

if (typeof globalThis.addEventListener === 'function') {
  globalThis.addEventListener('unhandledrejection', (event) => {
    const reason =
      event instanceof PromiseRejectionEvent ? event.reason : event;
    const message = reason instanceof Error ? reason.message : String(reason);
    throw new Error(`sqlite-worker unhandled rejection: ${message}`);
  });
}

attachInitializingSqliteWorkerHost(workerScope, async () => {
  Reflect.set(globalThis, 'sqlite3ApiConfig', SQLITE_WORKER_API_CONFIG);
  const sqlite3 = await sqlite3InitModule();
  return createSqliteWorkerHost(pickBackend(sqlite3));
});
