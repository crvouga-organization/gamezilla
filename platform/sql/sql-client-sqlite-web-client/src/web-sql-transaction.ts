import type { Logger } from '@platform/logger-shared/logger';
import {
  attachPipelinedCommit,
  type RunResult,
  type SqlClient,
  type SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import { transactionPrograms } from '@platform/sql-client-shared/statements';
import type { LetNextStart } from '@platform/sql-client-shared/write-order';
import {
  isTxPreempted,
  retryWhenPreempted,
} from '@platform/sql-client-sqlite-shared/preemption';
import type { WebSqlTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import type {
  RpcRequest,
  SqlWire,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  isLeaderLostError,
  isRpcTimeoutError,
  RPC_ERROR_TX_ABORTED,
  RPC_ERROR_TX_TIMEOUT,
  serializeSql,
  wasUntouched,
} from '@platform/sql-client-sqlite-web-shared/rpc';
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
  RPC_ERROR_TX_TIMEOUT,
];

type Ask = WebSqlTransport['request'];

function parseTxId(value: unknown): string {
  const { txId } = recordOf(value);
  if (typeof txId === 'string') return txId;
  throw new Error('beginTx returned no transaction id');
}

function openWebTx(request: Ask, txId: string, begin: unknown): SqlClient {
  const read = async <R extends Record<string, unknown>>(
    statement: SqlWire
  ): Promise<R[]> =>
    parseRows<R>(await request('txQuery', { txId, sql: statement }), 'txQuery');
  const run = async (statement: SqlWire): Promise<RunResult> =>
    parseRunResult(await request('txRun', { txId, sql: statement }), 'txRun');
  const tx: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: (q) => read(serializeSql(q)),
    run: (q) => run(serializeSql(q)),
    prepare: ({ sql, values }) => ({
      query: (params) => read({ sql, values: params ?? values }),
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
  if (isLeaderLostError(error) || isTxPreempted(error)) return true;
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
  readonly letNextStart: LetNextStart;
  readonly awaitNextOwner: AwaitNextOwner;
};

type Attempt = { isOwnerLost: boolean; mayGoAgain: () => boolean };

const startAttempt = (): Attempt => ({
  isOwnerLost: false,
  mayGoAgain: () => true,
});

async function runTransactionOnce<T>(
  { gate, transport, fn, logger, letNextStart, letGo }: TransactionArgs<T>,
  how: RpcRequest<'beginTx'>['payload'],
  attempt: Attempt
): Promise<T> {
  const request: Ask = async (op, payload) => {
    const answer = transport.request(op, payload);
    const takeBack = op === 'commitTx' ? letNextStart() : null;
    if (takeBack !== null) attempt.mayGoAgain = () => false;
    try {
      return await answer;
    } catch (error: unknown) {
      attempt.isOwnerLost ||= isLeaderLostError(error);
      if (takeBack !== null && wasUntouched(error))
        attempt.mayGoAgain = takeBack;
      throw error;
    }
  };
  return gate.use(async () => {
    // Both transports roll back late begin replies. No user work has run yet,
    // so a timed-out beginTx is safe to ask again while the worker warms up.
    let begin: unknown;
    for (let attempt = 1; ; attempt += 1) {
      try {
        begin = await request('beginTx', how);
        break;
      } catch (error: unknown) {
        if (!isRpcTimeoutError(error) || transport.pageReleased || attempt >= 3)
          throw error;
        letGo.throwIfAborted();
      }
    }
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

async function runWithSomeOwner<T>(
  args: TransactionArgs<T>,
  how: RpcRequest<'beginTx'>['payload']
): Promise<T> {
  const { mode, letGo, awaitNextOwner } = args;
  for (let failures = 1; failures < OWNER_ATTEMPTS; failures += 1) {
    const attempt = startAttempt();
    try {
      return await runTransactionOnce(args, how, attempt);
    } catch (error: unknown) {
      if (!attempt.isOwnerLost) throw error;
      if (mode !== 'read-only-snapshot' && !attempt.mayGoAgain()) throw error;
      letGo.throwIfAborted();
      await awaitNextOwner(failures);
      letGo.throwIfAborted();
    }
  }
  return runTransactionOnce(args, how, startAttempt());
}

export function runWebSqlTransaction<T>(args: TransactionArgs<T>): Promise<T> {
  const urgently = { priority: 'foreground' } as const;
  if (args.mode === 'foreground-local-write')
    return runWithSomeOwner(args, urgently);
  const calmly =
    args.mode === 'read-only-snapshot' ? ({ priority: 'read' } as const) : {};
  return retryWhenPreempted(
    (mayBePreempted) =>
      runWithSomeOwner(args, mayBePreempted ? calmly : urgently),
    args.letGo
  );
}
