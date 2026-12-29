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
  isLeaderLostError,
  isRetryableTxAbort,
  RPC_ERROR_TX_ABORTED,
  RPC_ERROR_TX_PREEMPTED,
  RPC_ERROR_TX_TIMEOUT,
  serializeSql,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import type { Sql } from '@platform/sql-shared/sql';
import type { ConnectionGate } from './connection-gate';
import {
  type AwaitNextOwner,
  OWNER_ATTEMPTS,
  parseRows,
  parseRunResult,
  recordOf,
} from './owner-answers';

const TX_ENDED: readonly unknown[] = [
  RPC_ERROR_TX_ABORTED,
  RPC_ERROR_TX_PREEMPTED,
  RPC_ERROR_TX_TIMEOUT,
];

type Statement = Parameters<typeof serializeSql>[0];
type Ask = WebSqlTransport['request'];

function parseTxId(value: unknown): string {
  const { txId } = recordOf(value);
  if (typeof txId === 'string') return txId;
  throw new Error('beginTx returned no transaction id');
}

function openWebTx(request: Ask, txId: string, begin: unknown): SqlClient {
  const query = async <R extends Record<string, unknown>>(
    q: Statement
  ): Promise<R[]> =>
    parseRows<R>(
      await request('txQuery', { txId, sql: serializeSql(q) }),
      'txQuery'
    );
  const run = async (q: Statement): Promise<RunResult> =>
    parseRunResult(
      await request('txRun', { txId, sql: serializeSql(q) }),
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
      const result = await request('txProgram', { txId, program });
      return result === null ? null : recordOf(result);
    });
  }
  if (recordOf(begin)['supportsRunBatch'] === true) {
    tx.runBatch = async (statements) => {
      await request('txRunBatch', {
        txId,
        statements: statements.map(serializeSql),
      });
    };
  }
  return tx;
}

type Commit = {
  readonly ask: () => Promise<unknown>;
  readonly asked: () => Promise<unknown> | undefined;
};

function armCommit(request: Ask, tx: SqlClient, txId: string): Commit {
  let answer: Promise<unknown> | undefined;
  const ask = (): Promise<unknown> => {
    answer ??= request('commitTx', { txId });
    return answer;
  };
  attachPipelinedCommit(tx, () => {
    void ask().catch(() => undefined);
  });
  return { ask, asked: () => answer };
}

function hasEnded(error: unknown): boolean {
  if (isLeaderLostError(error)) return true;
  return error instanceof Error && 'code' in error
    ? TX_ENDED.includes(error.code)
    : false;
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
  if (transport.pageReleased) return;
  await transport
    .request('rollbackTx', { txId })
    .catch((rollbackError: unknown) => {
      if (hasEnded(rollbackError)) return;
      logger.warn('rollback after a failed transaction failed', {
        txId,
        error: rollbackError,
      });
    });
}

type TransactionArgs<T> = {
  readonly gate: ConnectionGate;
  readonly transport: WebSqlTransport;
  readonly logger: Logger;
  readonly fn: (tx: SqlClient) => Promise<T>;
  readonly mode?: SqlTransactionMode | undefined;
  readonly letGo: AbortSignal;
  readonly letNextStart: () => void;
  readonly awaitNextOwner: AwaitNextOwner;
};

type Attempt = { isOwnerLost: boolean; isCommitAsked: boolean };

const startAttempt = (): Attempt => ({
  isOwnerLost: false,
  isCommitAsked: false,
});

function beginPayload(mode: SqlTransactionMode | undefined) {
  if (mode === 'foreground-local-write')
    return { priority: 'foreground' } as const;
  return mode === 'read-only-snapshot' ? ({ priority: 'read' } as const) : {};
}

async function runTransactionOnce<T>(
  { gate, transport, fn, logger, mode, letNextStart }: TransactionArgs<T>,
  attempt: Attempt
): Promise<T> {
  const request: Ask = async (op, payload) => {
    const answer = transport.request(op, payload);
    if (op === 'commitTx') {
      attempt.isCommitAsked = true;
      letNextStart();
    }
    try {
      return await answer;
    } catch (error: unknown) {
      attempt.isOwnerLost ||= isLeaderLostError(error);
      throw error;
    }
  };
  return gate.use(async () => {
    const begin = await request('beginTx', beginPayload(mode));
    const txId = parseTxId(begin);
    const tx = openWebTx(request, txId, begin);
    const commit = armCommit(request, tx, txId);
    try {
      const result = await fn(tx);
      await commit.ask();
      return result;
    } catch (error: unknown) {
      await rollbackWebTx(transport, txId, commit.asked(), logger);
      throw error;
    }
  });
}

export async function runWebSqlTransaction<T>(
  args: TransactionArgs<T>
): Promise<T> {
  const { mode, letGo, awaitNextOwner } = args;
  for (let failures = 1; failures < OWNER_ATTEMPTS; failures += 1) {
    const attempt = startAttempt();
    try {
      return await runTransactionOnce(args, attempt);
    } catch (error: unknown) {
      const isUnsaved =
        attempt.isOwnerLost &&
        (!attempt.isCommitAsked || mode === 'read-only-snapshot');
      if (!isUnsaved && !isRetryableTxAbort(error)) throw error;
      letGo.throwIfAborted();
      if (isUnsaved) await awaitNextOwner(failures);
      letGo.throwIfAborted();
    }
  }
  return runTransactionOnce(args, startAttempt());
}
