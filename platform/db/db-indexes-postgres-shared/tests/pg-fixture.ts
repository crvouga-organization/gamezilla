import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

function isRow<T extends Record<string, unknown>>(
  row: Record<string, unknown>
): row is T {
  return typeof row === 'object';
}

export function createStubClient(handlers: {
  readonly query: (sql: string) => Record<string, unknown>[];
  readonly run?: (sql: string) => void;
}): { readonly client: SqlClient; readonly ran: string[] } {
  const ran: string[] = [];
  const client: SqlClient = {
    connect: async () => {},
    disconnect: async () => {},
    query: async <T extends Record<string, unknown>>(q: Sql<T>): Promise<T[]> =>
      handlers.query(q.sql).filter(isRow<T>),
    run: async (q: Sql<unknown>) => {
      ran.push(q.sql);
      handlers.run?.(q.sql);
      return { changes: 0, lastInsertRowid: 0 };
    },
    transaction: async <T>(fn: (tx: SqlClient) => Promise<T>) => fn(client),
    prepare: () => {
      throw new Error('prepare not implemented in stub');
    },
  };
  return { client, ran };
}
