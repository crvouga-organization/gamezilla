import { assert } from '@platform/assert-shared/singleton';
import { sanitizePostgresUrlForBunSql } from '@platform/sql-client-postgres-shared/sanitize-url-for-bun-sql';
import { postgresRejectsStartupSearchPathOption } from '@platform/sql-client-postgres-shared/session-schema';
import type {
  PostgresSqlClient,
  PreparedStatement,
  RunResult,
  SqlClient,
  SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import type { Sql } from '@platform/sql-shared/sql';
import { SQL } from 'bun';
import { BunPostgresSqlClient, type BunSql } from './bun-postgres-client';

export class SqlClientImplBunPostgres implements PostgresSqlClient {
  private client: SqlClient;

  constructor(
    connection: string | URL | BunSql,
    readonly dbScope: PostgresDbScope
  ) {
    assert.defined(
      connection,
      'SqlClientImplBunPostgres requires a connection'
    );
    assert.nonEmptyString(
      dbScope.schema,
      'SqlClientImplBunPostgres requires a non-empty schema'
    );
    const sql =
      typeof connection === 'string' || connection instanceof URL
        ? new SQL(sanitizePostgresUrlForBunSql(connection), {
            bigint: true,
            prepare: false,
            ...startupOptions(connection, dbScope),
          })
        : connection;
    const pinSearchPathEachQuery =
      dbScope.schema !== 'public' ||
      ((typeof connection === 'string' || connection instanceof URL) &&
        postgresRejectsStartupSearchPathOption(String(connection)));
    this.client = new BunPostgresSqlClient(sql, {
      pinSearchPathEachQuery,
      dbScope,
    });
  }

  static connect(
    connection: string | URL,
    dbScope: PostgresDbScope
  ): SqlClientImplBunPostgres {
    return new SqlClientImplBunPostgres(connection, dbScope);
  }

  async connect(): Promise<void> {
    await this.client.connect();
  }

  disconnect(): Promise<void> {
    return this.client.disconnect();
  }

  query<T extends Record<string, unknown>>(query: Sql<T>): Promise<T[]> {
    return this.client.query(query);
  }

  run(query: Sql<unknown>): Promise<RunResult> {
    return this.client.run(query);
  }

  prepare<T extends Record<string, unknown>>(
    query: Sql<T>
  ): PreparedStatement<T> {
    return this.client.prepare(query);
  }

  transaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    mode?: SqlTransactionMode
  ): Promise<T> {
    return this.client.transaction(fn, mode);
  }
}

function startupOptions(
  connection: string | URL,
  dbScope: PostgresDbScope
): { readonly connection?: Record<string, string> } {
  if (postgresRejectsStartupSearchPathOption(String(connection))) return {};
  return { connection: { search_path: dbScope.schema } };
}
