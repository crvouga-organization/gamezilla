// @io-wall-ok dynamic
import type {
  ProgramResult,
  SqlClient,
  TransactionProgram,
} from '@platform/sql-client-shared/interface';
import {
  isOpfsSahPoolSupported,
  OpfsSahPoolBackend,
} from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import type { Sqlite3Static } from '@platform/sql-client-sqlite-web-shared/oo1-sql-client';
import type { SqliteWorkerPort } from '@platform/sql-client-sqlite-web-shared/protocol';
import type { LoadWatchProgram } from '@platform/sql-client-sqlite-web-shared/query-projection';
import type { SqliteWorkerBackend } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import { createSqliteWorkerHost } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import { attachInitializingSqliteWorkerHost } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-startup';
import {
  SQLITE_WORKER_API_CONFIG,
  sqliteProgramUrl,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-url';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

function pickBackend(sqlite3: Sqlite3Static): SqliteWorkerBackend {
  if (isOpfsSahPoolSupported()) {
    return new OpfsSahPoolBackend(sqlite3);
  }
  throw new Error('Durable SQLite requires OPFS sync access handles');
}

type SqliteProgram = {
  run: (tx: SqlClient, input: unknown) => Promise<ProgramResult>;
  prepare?: (input: unknown) => Promise<void>;
  watchProjection?: (name: string) => Awaited<ReturnType<LoadWatchProgram>>;
};

const loadedPrograms = new Map<string, Promise<SqliteProgram>>();

function loadProgram(
  program: Pick<TransactionProgram, 'module'>
): Promise<SqliteProgram> {
  const existing = loadedPrograms.get(program.module);
  if (existing !== undefined) return existing;
  const pending: Promise<SqliteProgram> = import(
    sqliteProgramUrl(program.module)
  ).catch((error: unknown) => {
    if (loadedPrograms.get(program.module) === pending)
      loadedPrograms.delete(program.module);
    throw error;
  });
  loadedPrograms.set(program.module, pending);
  return pending;
}

async function prepareProgram(program: TransactionProgram): Promise<void> {
  const loaded = await loadProgram(program).catch(() => null);
  await loaded?.prepare?.(program.input);
}

async function runProgram(
  tx: SqlClient,
  program: TransactionProgram
): Promise<ProgramResult | null> {
  const loaded = await loadProgram(program).catch(() => null);
  if (!loaded) return null;
  return loaded.run(tx, program.input);
}

const loadWatch: LoadWatchProgram = async (program) => {
  const loaded = await loadProgram(program);
  return loaded.watchProjection?.(program.name);
};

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
  return createSqliteWorkerHost(
    pickBackend(sqlite3),
    runProgram,
    loadWatch,
    prepareProgram
  );
});
