import type {
  PreparedStatement,
  RunResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import type { ClientWrap } from './client-wrap';

export type RecordedStatement = {
  readonly sql: string;
  readonly inTransaction: boolean;
};

function recordingClient(
  inner: SqlClient,
  log: RecordedStatement[],
  inTransaction = false
): SqlClient {
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query<T extends Record<string, unknown>>(query: Sql<T>): Promise<T[]> {
      log.push({ sql: query.sql, inTransaction });
      return inner.query(query);
    },
    run(query: Sql<unknown>): Promise<RunResult> {
      log.push({ sql: query.sql, inTransaction });
      return inner.run(query);
    },
    prepare<T extends Record<string, unknown>>(
      query: Sql<T>
    ): PreparedStatement<T> {
      return inner.prepare(query);
    },
    transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      return inner.transaction((tx) => fn(recordingClient(tx, log, true)));
    },
  };
}

export function recording(log: RecordedStatement[]): ClientWrap {
  return (inner) => recordingClient(inner, log);
}
