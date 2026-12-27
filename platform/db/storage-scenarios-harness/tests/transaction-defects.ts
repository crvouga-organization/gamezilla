import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import type { StoreParts } from '../src/server-store';
import {
  TRANSACTION_TARGET,
  transactionTarget,
} from '../src/transaction-target';

type Transact = SqlClient['transaction'];

function withTransactions(client: SqlClient, transaction: Transact): SqlClient {
  return {
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    query: (query) => client.query(query),
    run: (query) => client.run(query),
    prepare: (query) => client.prepare(query),
    transaction,
  };
}

const everyClient = (fault: (client: SqlClient) => Transact): StoreParts => ({
  clientOf: (client) => withTransactions(client, fault(client)),
});

const everyConnection = (
  fault: (connection: PostgresSqlClient) => Transact
): StoreParts => ({
  connectionOf: (connection) => ({
    ...withTransactions(connection, fault(connection)),
    dbScope: connection.dbScope,
  }),
});

const ignoresFailedStatements = everyClient(
  (client) => (body, mode) =>
    client.transaction(
      (tx) =>
        body({
          ...withTransactions(tx, tx.transaction),
          run: (query) =>
            tx.run(query).catch(() => ({ changes: 0, lastInsertRowid: 0 })),
        }),
      mode
    )
);

const answersBeforeTheCommit = everyConnection(
  (connection) => (body, mode) =>
    new Promise((resolve, reject) => {
      connection
        .transaction(async (tx) => {
          const result = await body(tx);
          resolve(result);
          return result;
        }, mode)
        .catch(reject);
    })
);

const commitsWhatFailed = everyClient((client) => async (body, mode) => {
  const failures: unknown[] = [];
  const results = await client.transaction(async (tx) => {
    try {
      return [await body(tx)];
    } catch (error) {
      failures.push(error);
      return [];
    }
  }, mode);
  for (const result of results) return result;
  throw failures[0];
});

const isolatesTooLittle = everyConnection(
  (connection) => (body, mode) =>
    connection.transaction(
      body,
      mode === 'read-only-snapshot' ? mode : 'read-committed'
    )
);

const readsWithoutASnapshot = everyClient(
  (client) => (body, mode) =>
    mode === 'read-only-snapshot'
      ? body(client)
      : client.transaction(body, mode)
);

const hidesTheReason = everyConnection((connection) => async (body, mode) => {
  try {
    return await connection.transaction(body, mode);
  } catch {
    throw new Error('the transaction failed');
  }
});

const staysStuckAfterAFailure: StoreParts = {
  clientOf: (client) => {
    const line = { tail: Promise.resolve<unknown>(undefined) };
    return withTransactions(client, (body, mode) => {
      const next = line.tail.then(() => client.transaction(body, mode));
      line.tail = next;
      return next;
    });
  },
};

const defect = (
  name: string,
  breaks: string,
  parts: StoreParts
): KnownDefect => ({
  name,
  breaks: `transactions.${breaks}`,
  faulty: transactionTarget(`storage/transactions@${name}`, parts),
  correct: TRANSACTION_TARGET,
});

export const ISOLATION_DEFECTS: readonly KnownDefect[] = [
  defect('isolates-too-little', 'work-is-applied-once', isolatesTooLittle),
  defect(
    'checks-a-rule-without-isolation',
    'a-rule-over-several-rows-holds',
    isolatesTooLittle
  ),
];

export const TRANSACTION_DEFECTS: readonly KnownDefect[] = [
  defect(
    'ignores-failed-statements',
    'apply-completely-or-not-at-all',
    ignoresFailedStatements
  ),
  defect(
    'answers-before-the-commit',
    'acknowledged-work-is-kept',
    answersBeforeTheCommit
  ),
  defect(
    'commits-what-failed',
    'refused-work-leaves-nothing',
    commitsWhatFailed
  ),
  defect(
    'reads-without-a-snapshot',
    'readers-see-one-committed-state',
    readsWithoutASnapshot
  ),
  defect('hides-the-reason', 'a-refusal-has-a-known-reason', hidesTheReason),
  defect(
    'stays-stuck-after-a-failure',
    'a-failure-blocks-nothing',
    staysStuckAfterAFailure
  ),
];
