import type { Logger } from '@platform/logger-shared/logger';
import {
  attachPipelinedCommit,
  type RunResult,
  type SqlClient,
  type SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import { transactionPrograms } from '@platform/sql-client-shared/statements';
import type { WebSqlTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import {
  isRetryableTxAbort,
  serializeSql,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import type { Sql } from '@platform/sql-shared/sql';
import type { ConnectionGate } from './connection-gate';

const TX_ABORT_RETRY_LIMIT = 8;

function isObjectValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isRowList<T extends Record<string, unknown>>(
  value: unknown
): value is T[] {
  return Array.isArray(value) && value.every(isObjectValue);
}

function parseRows<T extends Record<string, unknown>>(
  value: unknown,
  op: string
): T[] {
  if (!isRowList<T>(value))
    throw new Error(`${op} returned a value that is not a row list`);
  return value;
}

function isRunResult(value: unknown): value is RunResult {
  if (!isObjectValue(value)) return false;
  return (
    typeof value['changes'] === 'number' &&
    typeof value['lastInsertRowid'] === 'number'
  );
}

function parseRunResult(value: unknown, op: string): RunResult {
  if (!isRunResult(value)) throw new Error(`${op} returned no run result`);
  return value;
}

function recordOf(value: unknown): Record<string, unknown> {
  return isObjectValue(value) ? value : {};
}

type Statement = Parameters<typeof serializeSql>[0];

function parseTxId(value: unknown): string {
  const { txId } = recordOf(value);
  if (typeof txId === 'string') return txId;
  throw new Error('beginTx returned no transaction id');
}

function openWebTx(
  transport: WebSqlTransport,
  txId: string,
  begin: unknown
): SqlClient {
  const query = async <R extends Record<string, unknown>>(
    q: Statement
  ): Promise<R[]> =>
    parseRows<R>(
      await transport.request('txQuery', { txId, sql: serializeSql(q) }),
      'txQuery'
    );
  const run = async (q: Statement): Promise<RunResult> =>
    parseRunResult(
      await transport.request('txRun', { txId, sql: serializeSql(q) }),
      'txRun'
    );
  const tx: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: <R extends Record<string, unknown>>(q: Sql<R>) => query<R>(q),
    run,
    prepare: <R extends Record<string, unknown>>({ sql, values }: Sql<R>) => ({
      query: (params) => query<R>({ sql, values: params ?? values }),
      run: (params) => run({ sql, values: params ?? values }),
    }),
    transaction: async (innerFn) => innerFn(tx),
  };
  if (recordOf(begin)['supportsProgram'] === true) {
    transactionPrograms.set(tx, async (program) => {
      const result = await transport.request('txProgram', { txId, program });
      return result === null ? null : recordOf(result);
    });
  }
  if (recordOf(begin)['supportsRunBatch'] === true) {
    tx.runBatch = async (statements) => {
      await transport.request('txRunBatch', {
        txId,
        statements: statements.map(serializeSql),
      });
    };
  }
  return tx;
}

function armPipelinedCommit(
  transport: WebSqlTransport,
  tx: SqlClient,
  txId: string
): () => Promise<unknown> | undefined {
  let commitPromise: Promise<unknown> | undefined;
  attachPipelinedCommit(tx, () => {
    if (commitPromise !== undefined) return;
    const pending = transport.request('commitTx', { txId });
    commitPromise = pending;
    void pending.catch(() => undefined);
  });
  return () => commitPromise;
}

async function rollbackWebTx(
  transport: WebSqlTransport,
  txId: string,
  commitPromise: Promise<unknown> | undefined,
  logger: Logger
): Promise<void> {
  if (commitPromise !== undefined) {
    await commitPromise.catch(() => undefined);
    return;
  }
  await transport
    .request('rollbackTx', { txId })
    .catch((rollbackError: unknown) => {
      logger.warn('rollback after a failed transaction failed', {
        txId,
        error: rollbackError,
      });
    });
}

async function runTransactionOnce<T>(args: {
  readonly gate: ConnectionGate;
  readonly transport: WebSqlTransport;
  readonly logger: Logger;
  readonly fn: (tx: SqlClient) => Promise<T>;
  readonly mode?: SqlTransactionMode | undefined;
}): Promise<T> {
  const { gate, transport, fn, logger, mode } = args;
  return gate.use(async () => {
    const begin = await transport.request(
      'beginTx',
      mode === 'foreground-local-write'
        ? { priority: 'foreground' }
        : mode === 'read-only-snapshot'
          ? { priority: 'read' }
          : {}
    );
    const txId = parseTxId(begin);
    const tx = openWebTx(transport, txId, begin);
    const scheduledCommit = armPipelinedCommit(transport, tx, txId);
    try {
      const result = await fn(tx);
      await (scheduledCommit() ?? transport.request('commitTx', { txId }));
      return result;
    } catch (error: unknown) {
      await rollbackWebTx(transport, txId, scheduledCommit(), logger);
      throw error;
    }
  });
}

export async function runWebSqlTransaction<T>(args: {
  readonly gate: ConnectionGate;
  readonly transport: WebSqlTransport;
  readonly logger: Logger;
  readonly fn: (tx: SqlClient) => Promise<T>;
  readonly mode?: SqlTransactionMode | undefined;
}): Promise<T> {
  if (args.mode === 'foreground-local-write') return runTransactionOnce(args);
  for (let attempt = 0; attempt < TX_ABORT_RETRY_LIMIT; attempt += 1) {
    try {
      return await runTransactionOnce(args);
    } catch (error: unknown) {
      if (!isRetryableTxAbort(error) || attempt === TX_ABORT_RETRY_LIMIT - 1)
        throw error;
    }
  }
  throw new Error('SQLite transaction retry exhausted');
}
