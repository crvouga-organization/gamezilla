// @io-wall-ok dynamic
import {
  isOpfsSahPoolSupported,
  OpfsSahPoolBackend,
} from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import type { Sqlite3Static } from '@platform/sql-client-sqlite-web-shared/oo1-sql-client';
import type { SqliteWorkerPort } from '@platform/sql-client-sqlite-web-shared/protocol';
import type { SqliteWorkerBackend } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import { createSqliteWorkerHost } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import { attachInitializingSqliteWorkerHost } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-startup';
import { SQLITE_WORKER_API_CONFIG } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-url';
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
