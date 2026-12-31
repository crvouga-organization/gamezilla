// @io-wall-ok dynamic
import type {
  ProgramResult,
  SqlClient,
  TransactionProgram,
} from '@platform/sql-client-shared/interface';
import { noStorageError } from '@platform/sql-client-sqlite-web-client/no-storage-error';
import { isOpfsSahPoolSupported } from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import { wallOpfsSahPoolBackend } from '@platform/sql-client-sqlite-web-client/wall-io';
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
    return wallOpfsSahPoolBackend(sqlite3);
  }
  throw noStorageError();
}

type SqliteProgram = {
  run: (tx: SqlClient, input: unknown) => Promise<ProgramResult>;
  prepare?: (input: unknown) => Promise<void>;
  watchProjection?: (name: string) => Awaited<ReturnType<LoadWatchProgram>>;
};

function importProgram(
  program: Pick<TransactionProgram, 'module'>
): Promise<SqliteProgram> {
  return import(sqliteProgramUrl(program.module));
}

function createProgramLoader() {
  let cached: {
    readonly module: string;
    readonly pending: Promise<SqliteProgram>;
  } | null = null;

  const loadProgram = (
    program: Pick<TransactionProgram, 'module'>
  ): Promise<SqliteProgram> => {
    if (cached !== null && cached.module === program.module) {
      return cached.pending;
    }
    const pending = importProgram(program).catch((error: unknown) => {
      if (cached?.pending === pending) cached = null;
      throw error;
    });
    cached = { module: program.module, pending };
    return pending;
  };

  return {
    prepareProgram: async (program: TransactionProgram): Promise<void> => {
      const loaded = await loadProgram(program).catch(() => null);
      await loaded?.prepare?.(program.input);
    },
    runProgram: async (
      tx: SqlClient,
      program: TransactionProgram
    ): Promise<ProgramResult | null> => {
      const loaded = await loadProgram(program).catch(() => null);
      if (!loaded) return null;
      return loaded.run(tx, program.input);
    },
    loadWatch: (async (program) => {
      const loaded = await loadProgram(program);
      return loaded.watchProjection?.(program.name);
    }) satisfies LoadWatchProgram,
  };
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
  const programs = createProgramLoader();
  return createSqliteWorkerHost(
    pickBackend(sqlite3),
    programs.runProgram,
    programs.loadWatch,
    programs.prepareProgram
  );
});
