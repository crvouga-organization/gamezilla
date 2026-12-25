import type {
  PostgresSqlClient,
  PreparedStatement,
  RunResult,
  SqlClient,
  SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import type { Sql, Value } from '@platform/sql-shared/sql';
import {
  createPgSessionClient,
  createPgSessionTxControl,
  pgQueryRows,
  pgQueryWithOptionalSearchPathPin,
  pgRunResultFromQuery,
  postgresTransactionClause,
} from './impl-pg-shared';
import type { Pool, QueryResult } from './pg-types';
import {
  assertPgSessionSchema,
  pinAndVerifyOnPooler,
  setPgSessionSchema,
} from './session-schema';
import {
  commitPgSession,
  rollbackPgSession,
  withPgSession,
} from './transaction-outcome';

export class SqlClientImplPg implements PostgresSqlClient {
  constructor(
    private readonly pool: Pool,
    readonly dbScope: PostgresDbScope,
    private readonly pinSearchPathEachQuery = false
  ) {}

  async connect(): Promise<void> {
    const client = await this.pool.connect();
    return withPgSession(client, async () => {
      if (this.pinSearchPathEachQuery)
        return pinAndVerifyOnPooler(client, this.dbScope);
      await setPgSessionSchema(client, this.dbScope);
      await assertPgSessionSchema(client, this.dbScope);
    });
  }

  async disconnect(): Promise<void> {
    await this.pool.end();
  }

  private pgQuery(sql: string, params?: unknown[]): Promise<QueryResult> {
    return pgQueryWithOptionalSearchPathPin({
      queryable: this.pool,
      dbScope: this.dbScope,
      pinSearchPathEachQuery: this.pinSearchPathEachQuery,
      sql,
      params,
    });
  }

  async query<T extends Record<string, unknown>>(query: Sql<T>): Promise<T[]> {
    const res = await this.pgQuery(query.sql, [...query.values]);
    return pgQueryRows(res, query);
  }

  async run(query: Sql<unknown>): Promise<RunResult> {
    const res = await this.pgQuery(query.sql, [...query.values]);
    return pgRunResultFromQuery(res);
  }

  prepare<T extends Record<string, unknown>>(
    query: Sql<T>
  ): PreparedStatement<T> {
    const text = query.sql;
    return {
      query: async (params?: Value[]) => {
        const res = await this.pgQuery(text, params);
        return pgQueryRows(res, query);
      },
      run: async (params?: Value[]) => {
        const res = await this.pgQuery(text, params);
        return pgRunResultFromQuery(res);
      },
    };
  }

  async transaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    mode?: SqlTransactionMode
  ): Promise<T> {
    const client = await this.pool.connect();
    return withPgSession(client, async () => {
      const txControl = createPgSessionTxControl();
      await client.query(`BEGIN ${postgresTransactionClause(mode)}`);
      try {
        if (this.pinSearchPathEachQuery) {
          await setPgSessionSchema(client, this.dbScope);
        }
        const txSql = propagateRequestMeta(
          this,
          createPgSessionClient(client, this.dbScope, txControl)
        );
        const out = await fn(txSql);
        await txControl.closeAndDrain();
        await commitPgSession(client);
        return out;
      } catch (err) {
        await txControl.closeAndDrain();
        return rollbackPgSession(client, err);
      }
    });
  }
}
