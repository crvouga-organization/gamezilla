import { assert } from '@platform/assert-shared/singleton';
import type {
  PreparedStatement,
  ProjectedQuery,
  ProjectionResult,
  RunResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import {
  transactionProgramPreparers,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
import { createSerializedSqliteClient } from '@platform/sql-client-sqlite-shared/serialized-sqlite-client';
import { createTransactionChain } from '@platform/sql-client-sqlite-shared/transaction-chain';
import type { Sql, Value } from '@platform/sql-shared/sql';
import type {
  SqliteWorkerOp,
  SqliteWorkerOps,
  SqliteWorkerPort,
} from './protocol';
import { isSqliteWorkerResponse, sqliteWorkerRequest } from './protocol';
import { parseRowList } from './row-list';
import type { SqlWire } from './rpc';
import { createRpcIdFactory, rehydrateError, serializeSql } from './rpc';

export type SqliteWorkerRpc = {
  request: <O extends SqliteWorkerOp>(
    op: O,
    args: SqliteWorkerOps[O]['args']
  ) => Promise<SqliteWorkerOps[O]['result']>;
  abortAll: (reason: Error) => void;
  end: (reason: Error) => void;
};

type Pending = {
  resolve(value: unknown): void;
  readonly reject: (error: Error) => void;
};

export function createSqliteWorkerRpc(port: SqliteWorkerPort): SqliteWorkerRpc {
  const pending = new Map<string, Pending>();
  const nextId = createRpcIdFactory('sqlw');
  let ended: Error | null = null;
  const abortAll = (reason: Error): void => {
    for (const [, entry] of pending) entry.reject(reason);
    pending.clear();
  };

  port.onmessage = (event) => {
    const data = event.data;
    if (!isSqliteWorkerResponse(data)) return;
    const entry = pending.get(data.id);
    if (entry === undefined) return;
    pending.delete(data.id);
    if (data.ok) {
      entry.resolve(data.result);
    } else {
      entry.reject(rehydrateError(data.error));
    }
  };

  return {
    request: (op, args) =>
      new Promise((resolve, reject) => {
        if (ended !== null) {
          reject(ended);
          return;
        }
        const id = nextId();
        pending.set(id, { resolve, reject });
        port.postMessage(sqliteWorkerRequest(id, op, args));
      }),
    abortAll,
    end: (reason) => {
      ended = reason;
      abortAll(reason);
    },
  };
}

const EARLY_PREPARE_ID = 'early-prepare';

export function prepareProgramEarly(
  port: Pick<SqliteWorkerPort, 'postMessage'>,
  module: string
): void {
  assert.nonEmptyString(module, 'an early program must be named');
  port.postMessage(
    sqliteWorkerRequest(EARLY_PREPARE_ID, 'prepareProgram', {
      module,
      input: { kind: 'prepare', target: 'base' },
    })
  );
}

export type SqliteWorkerSqlClient = SqlClient & {
  readonly directClient?: SqlClient;
  exportDatabaseBytesAsync: () => Promise<Uint8Array>;
  importDatabaseBytesAsync: (bytes: Uint8Array) => Promise<void>;
};

function hasDirectClient(
  client: SqlClient
): client is SqlClient & { readonly directClient: SqlClient } {
  return (
    'directClient' in client &&
    typeof client.directClient === 'object' &&
    client.directClient !== null
  );
}

export function directWorkerSqlClient(client: SqlClient): SqlClient {
  return hasDirectClient(client) ? client.directClient : client;
}

function toRunResult(result: RunResult): RunResult {
  return { changes: result.changes, lastInsertRowid: result.lastInsertRowid };
}

function attachRollbackFailure(
  error: unknown,
  rollbackError: unknown
): unknown {
  if (error instanceof Error && error.cause === undefined) {
    return Object.assign(error, { cause: rollbackError });
  }
  return error;
}

async function rollbackAfterFailure(
  rpc: SqliteWorkerRpc,
  error: unknown
): Promise<unknown> {
  try {
    await rpc.request('run', { sql: 'ROLLBACK', values: [] });
    return error;
  } catch (rollbackError: unknown) {
    return attachRollbackFailure(error, rollbackError);
  }
}

async function requestRows<T extends Record<string, unknown>>(
  rpc: SqliteWorkerRpc,
  wire: SqlWire
): Promise<T[]> {
  const rows = await rpc.request('query', wire);
  if (!Array.isArray(rows)) throw new Error('Expected SQLite rows');
  return parseRowList<T>(rows);
}

type WorkerClientOptions = {
  readonly rpc: SqliteWorkerRpc;
  readonly onDisconnect: () => Promise<void>;
  readonly supportsProgram?: boolean;
  readonly supportsRunBatch?: boolean;
};

export const workerProjections = new WeakMap<
  SqlClient,
  (query: ProjectedQuery) => Promise<ProjectionResult>
>();
function workerConnection(args: WorkerClientOptions): SqliteWorkerSqlClient {
  const { rpc } = args;
  const client: SqliteWorkerSqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => args.onDisconnect(),
    query: <T extends Record<string, unknown>>(query: Sql<T>) =>
      requestRows<T>(rpc, serializeSql(query)),
    run: async (query: Sql<unknown>) =>
      toRunResult(await rpc.request('run', serializeSql(query))),
    prepare: <T extends Record<string, unknown>>(
      query: Sql<T>
    ): PreparedStatement<T> => ({
      query: (params?: Value[]) =>
        requestRows<T>(rpc, {
          sql: query.sql,
          values: params ?? query.values,
        }),
      run: async (params?: Value[]) =>
        toRunResult(
          await rpc.request('run', {
            sql: query.sql,
            values: params ?? query.values,
          })
        ),
    }),
    transaction: async <T>(fn: (tx: SqlClient) => Promise<T>) => {
      await rpc.request('run', { sql: 'BEGIN', values: [] });
      try {
        const result = await fn(client);
        await rpc.request('run', { sql: 'COMMIT', values: [] });
        return result;
      } catch (error: unknown) {
        throw await rollbackAfterFailure(rpc, error);
      }
    },
    exportDatabaseBytesAsync: () => rpc.request('exportBytes', {}),
    importDatabaseBytesAsync: async (bytes) => {
      await rpc.request('importBytes', { bytes });
    },
  };
  if (args.supportsProgram) {
    transactionPrograms.set(client, (program) =>
      rpc.request('program', program)
    );
    transactionProgramPreparers.set(client, async (program) => {
      await rpc.request('prepareProgram', program);
    });
  }
  if (args.supportsRunBatch) {
    client.runBatch = async (statements) => {
      await rpc.request('runBatch', {
        statements: statements.map(serializeSql),
      });
    };
  }
  workerProjections.set(client, (query) => rpc.request('query', query));
  return client;
}

export function createSqliteWorkerSqlClient(
  args: WorkerClientOptions
): SqliteWorkerSqlClient {
  const client = workerConnection(args);
  const enqueue = createTransactionChain();
  const { runBatch } = client;
  const serialized: SqliteWorkerSqlClient = {
    ...createSerializedSqliteClient(client, enqueue),
    directClient: client,
    ...(runBatch && {
      runBatch: (statements) => enqueue(() => runBatch(statements)),
    }),
    exportDatabaseBytesAsync: () =>
      enqueue(() => client.exportDatabaseBytesAsync()),
    importDatabaseBytesAsync: (bytes) =>
      enqueue(() => client.importDatabaseBytesAsync(bytes)),
  };
  workerProjections.set(serialized, (query) =>
    enqueue(() => args.rpc.request('query', query))
  );
  const prepareProgram = transactionProgramPreparers.get(client);
  if (prepareProgram !== undefined)
    transactionProgramPreparers.set(serialized, prepareProgram);
  return serialized;
}
