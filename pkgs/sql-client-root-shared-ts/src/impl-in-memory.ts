import type { Sql, Value } from '@pkgs/sql-root-shared-ts/sql';
import type { RunResult, SqlClient } from './interface';

export function createInMemorySqlClient(): SqlClient {
  const client: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: <T extends Record<string, unknown>>(_query: Sql<T>) =>
      Promise.resolve([]),
    run: (_query: Sql<unknown>) =>
      Promise.resolve({ changes: 0, lastInsertRowid: 0 } satisfies RunResult),
    transaction: async (fn) => {
      return fn(client);
    },
    prepare: <T extends Record<string, unknown>>(query: Sql<T>) => ({
      query: (_params?: Value[]) => {
        void query;
        return Promise.resolve([]);
      },
      run: (_params?: Value[]) =>
        new Promise((resolve) => {
          void query;
          resolve({
            changes: 0,
            lastInsertRowid: 0,
          } satisfies RunResult);
        }),
    }),
  };

  return client;
}
