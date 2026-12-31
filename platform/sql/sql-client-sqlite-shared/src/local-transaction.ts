import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { TransactionHealth } from './transaction-health';
import { createTransactionHealth } from './transaction-health';

type LocalTransaction = {
  readonly health: TransactionHealth;
  isOver: boolean;
};

function guarded(connection: SqlClient, state: LocalTransaction): SqlClient {
  const attempt = <T>(
    statement: string,
    carryOut: () => Promise<T>
  ): Promise<T> => {
    if (state.isOver) return Promise.reject(new Error('Transaction is over'));
    try {
      state.health.assertAccepts(statement);
      const answer = carryOut();
      state.health.succeeded(statement);
      return answer;
    } catch (error: unknown) {
      state.health.failed(error);
      return Promise.reject(error);
    }
  };
  const tx: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: (query) => attempt(query.sql, () => connection.query(query)),
    run: (query) => attempt(query.sql, () => connection.run(query)),
    prepare: (query) => ({
      query: (params) =>
        attempt(query.sql, () => connection.prepare(query).query(params)),
      run: (params) =>
        attempt(query.sql, () => connection.prepare(query).run(params)),
    }),
    transaction: (fn) => fn(tx),
  };
  return tx;
}

export async function runLocalTransaction<T>(
  connection: SqlClient,
  control: (statement: 'BEGIN' | 'COMMIT' | 'ROLLBACK') => void,
  fn: (tx: SqlClient) => Promise<T>
): Promise<T> {
  const state = { health: createTransactionHealth(), isOver: false };
  control('BEGIN');
  try {
    const result = await fn(guarded(connection, state));
    state.health.assertMayCommit();
    control('COMMIT');
    return result;
  } catch (error: unknown) {
    control('ROLLBACK');
    throw error;
  } finally {
    state.isOver = true;
  }
}
