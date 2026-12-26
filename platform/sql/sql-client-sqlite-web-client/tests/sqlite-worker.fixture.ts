import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createWebSqlClient } from '@platform/sql-client-sqlite-web-client/web-sql-client';
import {
  createMemorySqliteWorkerBackend,
  MEMORY_VFS_NAME,
} from '@platform/sql-client-sqlite-web-shared/memory-backend';
import type { Sqlite3Static } from '@platform/sql-client-sqlite-web-shared/oo1-sql-client';
import type { SqliteWorkerRequest } from '@platform/sql-client-sqlite-web-shared/protocol';
import type { SqliteWorkerBackend } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import {
  attachSqliteWorkerHost,
  createSqliteWorkerHost,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import type { SqliteWorkerHandle } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';
import { createSqliteWorkerSqlOwner } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';
import sql from '@platform/sql-shared/sql';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

const sqlite3Ready: Promise<Sqlite3Static> = sqlite3InitModule();

export async function memoryBackend(): Promise<SqliteWorkerBackend> {
  return createMemorySqliteWorkerBackend(await sqlite3Ready);
}

type FakeWorkerProgramHooks =
  | Parameters<typeof createSqliteWorkerHost>[1]
  | {
      readonly run?: Parameters<typeof createSqliteWorkerHost>[1];
      readonly prepare?: Parameters<typeof createSqliteWorkerHost>[3];
    };

export function createFakeWorker(
  backend: SqliteWorkerBackend,
  onTerminate?: () => void,
  trace?: { requests: SqliteWorkerRequest[]; legacy: boolean },
  program?: FakeWorkerProgramHooks
): SqliteWorkerHandle {
  const channel = new MessageChannel();
  const runProgram = typeof program === 'function' ? program : program?.run;
  const prepareProgram =
    typeof program === 'function' ? undefined : program?.prepare;
  const host = createSqliteWorkerHost(
    backend,
    runProgram,
    undefined,
    prepareProgram
  );
  const detach = attachSqliteWorkerHost(channel.port2, {
    handle: async (request) => {
      trace?.requests.push(request);
      if (trace?.legacy && request.op === 'query') {
        const { sql, values } = request.args;
        return host.handle({ ...request, args: { sql, values } });
      }
      const response = await host.handle(request);
      if (trace?.legacy && request.op === 'open' && response.ok)
        return {
          ...response,
          result: { persistent: false, vfs: MEMORY_VFS_NAME },
        };
      return response;
    },
    dispose: () => host.dispose(),
  });
  const callerPort = channel.port1;
  callerPort.start();
  channel.port2.start();
  let onerror: ((event: ErrorEvent) => void) | null = null;
  return {
    postMessage: (message) => callerPort.postMessage(message),
    get onmessage() {
      return callerPort.onmessage;
    },
    set onmessage(handler) {
      callerPort.onmessage = handler;
    },
    get onerror() {
      return onerror;
    },
    set onerror(handler) {
      onerror = handler;
    },
    terminate: () => {
      detach();
      void host.dispose();
      callerPort.close();
      channel.port2.close();
      onTerminate?.();
    },
  };
}

export async function openBatchFixture(
  legacy = false,
  program?: Parameters<typeof createSqliteWorkerHost>[1],
  prepareProgram?: Parameters<typeof createSqliteWorkerHost>[3]
) {
  const requests: SqliteWorkerRequest[] = [];
  const backend = await memoryBackend();
  const logger = createNoopLogger();
  const { timers } = createHarnessClock();
  const client = createWebSqlClient('batch', {
    timers,
    logger,
    wipeChannel: 'batch-wipe',
    forceLeaderElection: true,
    createOwner: ({ dbName }) =>
      createSqliteWorkerSqlOwner({
        dbName,
        timers,
        logger,
        spawnWorker: () =>
          createFakeWorker(
            backend,
            undefined,
            { requests, legacy },
            prepareProgram === undefined
              ? program
              : {
                  ...(program !== undefined ? { run: program } : {}),
                  prepare: prepareProgram,
                }
          ),
      }),
  });
  await client.run(
    sql`CREATE TABLE batch_rows (id INTEGER PRIMARY KEY, label TEXT)`
  );
  requests.length = 0;
  return { client, requests, [Symbol.asyncDispose]: () => client.disconnect() };
}

export function insertRow(id: number) {
  return sql`INSERT INTO batch_rows (id, label) VALUES (${id}, ${"it's ? bound " + id})`;
}
