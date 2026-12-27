import type {
  PreparedStatement,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import type { Sql, Value } from '@platform/sql-shared/sql';
import { createTransactionChain } from './transaction-chain';

export function createSerializedSqliteClient(
  connection: SqlClient,
  enqueue = createTransactionChain()
): SqlClient {
  const prepare = <T extends Record<string, unknown>>(
    query: Sql<T>
  ): PreparedStatement<T> => {
    let statement: PreparedStatement<T> | undefined;
    const get = () => (statement ??= connection.prepare(query));
    return {
      query: (params?: Value[]) =>
        enqueue(() => get().query(params), 'background'),
      run: (params?: Value[]) => enqueue(() => get().run(params), 'background'),
    };
  };
  return {
    connect: () => connection.connect(),
    disconnect: () => connection.disconnect(),
    query: (query) => enqueue(() => connection.query(query), 'background'),
    run: (query) => enqueue(() => connection.run(query), 'background'),
    prepare,
    transaction: (fn, mode) =>
      enqueue(
        () => connection.transaction(fn, mode),
        mode === 'foreground-local-write' ? 'foreground' : 'background'
      ),
  };
}
