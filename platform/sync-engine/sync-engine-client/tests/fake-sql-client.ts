import type {
  RunResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import { isRowRecords } from '@platform/sync-engine-client/shared-watch-registry';

export type FakeSqlHandlers = {
  readonly query: (
    statement: Sql<Record<string, unknown>>
  ) => Promise<Record<string, unknown>[]>;
  readonly run: (statement: Sql<unknown>) => Promise<RunResult>;
};

export function fakeSqlClient(handlers: FakeSqlHandlers): SqlClient {
  const client: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async <T extends Record<string, unknown>>(statement: Sql<T>) => {
      const rows = await handlers.query(statement);
      if (!isRowRecords<T>(rows)) {
        throw new TypeError('fake query answered a non-row value');
      }
      return rows;
    },
    run: handlers.run,
    transaction: async (fn) => fn(client),
    prepare: () => {
      throw new Error('fake SQL client does not prepare statements');
    },
  };
  return client;
}
