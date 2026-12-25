import {
  attachPipelinedCommit,
  type PostgresSqlClient,
  type PreparedStatement,
  type RunResult,
  type SqlClient,
  type SqlTransactionMode,
} from '@pkgs/sql-client-root-shared-ts/interface';
import type { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { isTransientConflict } from '@pkgs/sql-client-root-shared-ts/transient-conflict';
import type { Sql, Value } from '@pkgs/sql-root-shared-ts/sql';
import {
  createPgSessionClient,
  createPgSessionTxControl,
  pgQueryRows,
  pgQueryWithOptionalSearchPathPin,
  pgRunResultFromQuery,
  postgresTransactionClause,
} from './impl-pg-shared';
import type { Client, QueryResult } from './pg-types';
import { pgSessionGate } from './session-gate';
import {
  assertPgSessionSchema,
  pinAndVerifyOnPooler,
  setPgSessionSchema,
} from './session-schema';
import { commitPgSession, rollbackPgSession } from './transaction-outcome';

function unwrapTransactionFailure(
  err: unknown,
  txControl: ReturnType<typeof createPgSessionTxControl>,
  commitError?: unknown
): unknown {
  if (isTransientConflict(err)) return err;
  const conflict =
    txControl.firstTransientConflict() ??
    (isTransientConflict(commitError) ? commitError : undefined);
  return conflict ?? err;
}

export class SqlClientImplPgClient implements PostgresSqlClient {
  constructor(
    private readonly client: Client,
    readonly dbScope: PostgresDbScope,
    private readonly pinSearchPathEachQuery = false
  ) {}

  connect(): Promise<void> {
    return pgSessionGate(this.client).exclusive(async () => {
      const client = this.client;
      if (this.pinSearchPathEachQuery)
        return pinAndVerifyOnPooler(client, this.dbScope);
      await setPgSessionSchema(client, this.dbScope);
      await assertPgSessionSchema(client, this.dbScope);
    });
  }

  async disconnect(): Promise<void> {
    await pgSessionGate(this.client).close();
  }

  private pgQuery(sql: string, params?: unknown[]): Promise<QueryResult> {
    const gate = pgSessionGate(this.client);
    const run = () =>
      pgQueryWithOptionalSearchPathPin({
        queryable: this.client,
        dbScope: this.dbScope,
        pinSearchPathEachQuery: this.pinSearchPathEachQuery,
        sql,
        params,
      });
    return this.pinSearchPathEachQuery ? gate.exclusive(run) : gate.query(run);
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

  private async startPipelinedBegin(
    mode: SqlTransactionMode | undefined
  ): Promise<
    ((commitPromise: Promise<unknown> | undefined) => Promise<void>) | undefined
  > {
    const beginSql = `BEGIN ${postgresTransactionClause(mode)}`;
    if (mode !== 'serializable-pipelined-begin') {
      await this.client.query(beginSql);
      return undefined;
    }
    let beginFailed = false;
    let beginError: unknown;
    const beginPromise = this.client.query(beginSql).catch((error: unknown) => {
      beginFailed = true;
      beginError = error;
    });
    return async (commitPromise) => {
      await beginPromise;
      if (!beginFailed) return;
      await commitPromise?.catch(() => undefined);
      throw beginError;
    };
  }

  private async runPipelinedTransaction<T>(
    mode: SqlTransactionMode | undefined,
    txControl: ReturnType<typeof createPgSessionTxControl>,
    txSql: SqlClient,
    fn: (tx: SqlClient) => Promise<T>
  ): Promise<T> {
    const verifyBegin = await this.startPipelinedBegin(mode);
    let commitPromise: Promise<unknown> | undefined;
    let commitError: unknown;
    attachPipelinedCommit(txSql, () => {
      if (commitPromise !== undefined) return;
      txControl.seal();
      const pending = commitPgSession(this.client);
      commitPromise = pending;
      pending.catch((error: unknown) => {
        commitError = error;
      });
    });
    try {
      const out = await fn(txSql);
      await txControl.closeAndDrain();
      await verifyBegin?.(commitPromise);
      await (commitPromise ?? commitPgSession(this.client));
      return out;
    } catch (err) {
      await txControl.closeAndDrain();
      await verifyBegin?.(commitPromise);
      if (commitPromise !== undefined) {
        await commitPromise.catch((error: unknown) => {
          commitError ??= error;
        });
      } else {
        return rollbackPgSession(
          this.client,
          unwrapTransactionFailure(err, txControl)
        );
      }
      throw unwrapTransactionFailure(err, txControl, commitError);
    }
  }

  transaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    mode?: SqlTransactionMode
  ): Promise<T> {
    return pgSessionGate(this.client).exclusive(async () => {
      const beginSql = `BEGIN ${postgresTransactionClause(mode)}`;
      const txControl = createPgSessionTxControl();
      const txSql = propagateRequestMeta(
        this,
        createPgSessionClient(this.client, this.dbScope, txControl)
      );
      if (this.client.pipeline === true && !this.pinSearchPathEachQuery) {
        return this.runPipelinedTransaction(mode, txControl, txSql, fn);
      }
      await this.client.query(beginSql);
      try {
        if (this.pinSearchPathEachQuery) {
          await setPgSessionSchema(this.client, this.dbScope);
        }
        const out = await fn(txSql);
        await txControl.closeAndDrain();
        await commitPgSession(this.client);
        return out;
      } catch (err) {
        await txControl.closeAndDrain();
        return rollbackPgSession(
          this.client,
          unwrapTransactionFailure(err, txControl)
        );
      }
    });
  }
}
