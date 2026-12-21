import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { assertAgnosticSql } from './agnostic-sql';
import type {
  PreparedStatement,
  RunResult,
  SqlClient,
  SqlTransactionMode,
} from './interface';

export class SqlClientImplAgnostic implements SqlClient {
  constructor(private readonly client: SqlClient) {}

  getUnderlyingClient(): SqlClient {
    return this.client instanceof SqlClientImplAgnostic
      ? this.client.getUnderlyingClient()
      : this.client;
  }

  connect(): Promise<void> {
    return this.client.connect();
  }

  disconnect(): Promise<void> {
    return this.client.disconnect();
  }

  query<T extends Record<string, unknown>>(query: Sql<T>): Promise<T[]> {
    return new Promise<T[]>((resolve) => {
      assertAgnosticSql(query.sql);
      resolve(this.client.query(query));
    });
  }

  run(query: Sql<unknown>): Promise<RunResult> {
    return new Promise<RunResult>((resolve) => {
      assertAgnosticSql(query.sql);
      resolve(this.client.run(query));
    });
  }

  prepare<T extends Record<string, unknown>>(
    query: Sql<T>
  ): PreparedStatement<T> {
    assertAgnosticSql(query.sql);
    return this.client.prepare(query);
  }

  transaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    mode?: SqlTransactionMode
  ): Promise<T> {
    return new Promise<T>((resolve) => {
      resolve(
        this.client.transaction(async (tx) => {
          const wrapped = new SqlClientImplAgnostic(tx);
          return fn(wrapped);
        }, mode)
      );
    });
  }
}

export function getUnderlyingSqlClient(client: SqlClient): SqlClient {
  return client instanceof SqlClientImplAgnostic
    ? client.getUnderlyingClient()
    : client;
}
