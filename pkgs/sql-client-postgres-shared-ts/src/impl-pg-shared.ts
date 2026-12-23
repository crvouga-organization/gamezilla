import type {
  PostgresSqlClient,
  PreparedStatement,
  RunResult,
  SqlClient,
  SqlTransactionMode,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { questionMarkParamsToDollarParams } from '@pkgs/sql-client-root-shared-ts/positional-params';
import type { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { quotePgIdent } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { isTransientConflict } from '@pkgs/sql-client-root-shared-ts/transient-conflict';
import type { Sql, Value } from '@pkgs/sql-root-shared-ts/sql';
import { pgQueryRows } from './normalize-pg-int8';
import type {
  Pool,
  PoolClient,
  PoolConnectCallback,
  QueryResult,
} from './pg-types';
import { adaptPgQuery, leasePgQuery, serialPgQuery } from './query-adapter';
import {
  commitPgSession,
  rollbackPgSession,
  withPgSession,
} from './transaction-outcome';

export function postgresTransactionClause(
  mode: SqlTransactionMode | undefined
): string {
  if (mode === 'read-only-snapshot') {
    return 'ISOLATION LEVEL REPEATABLE READ READ ONLY';
  }
  if (mode === 'read-committed') {
    return 'ISOLATION LEVEL READ COMMITTED';
  }
  return 'ISOLATION LEVEL SERIALIZABLE';
}

export function readLastInsertRowid(
  rows: readonly Record<string, unknown>[] | undefined | null
): number {
  const id = rows?.[0]?.['id'];
  if (typeof id === 'string' && !/^-?\d+$/.test(id)) return 0;
  if (
    typeof id === 'number' ||
    typeof id === 'string' ||
    typeof id === 'bigint'
  ) {
    const n = Number(id);
    return Number.isSafeInteger(n) ? n : 0;
  }
  return 0;
}

export { pgQueryRows } from './normalize-pg-int8';

export function pgRunResultFromQuery(res: QueryResult): RunResult {
  return {
    changes: res.rowCount ?? 0,
    lastInsertRowid: readLastInsertRowid(res.rows),
  };
}

export type PgExecutor = Pick<PoolClient, 'query'>;

export type PgSearchPathPinQueryArgs = {
  queryable: PgExecutor;
  dbScope: PostgresDbScope;
  pinSearchPathEachQuery: boolean;
  sql: string;
  params?: unknown[] | undefined;
};

function isPgPool(queryable: PgExecutor): queryable is Pool {
  return (
    'connect' in queryable &&
    typeof queryable.connect === 'function' &&
    'totalCount' in queryable &&
    typeof queryable.totalCount === 'number'
  );
}

async function pgQueryOnPinnedSession(
  executor: PgExecutor,
  dbScope: PostgresDbScope,
  text: string,
  vals: readonly unknown[]
): Promise<QueryResult> {
  await executor.query('BEGIN');
  try {
    await executor.query(
      `SET LOCAL search_path TO ${quotePgIdent(dbScope.schema)}`
    );
    const result =
      vals.length > 0
        ? await executor.query(text, [...vals])
        : await executor.query(text);
    await commitPgSession(executor);
    return result;
  } catch (error: unknown) {
    return rollbackPgSession(executor, error);
  }
}

export async function pgQueryWithOptionalSearchPathPin(
  args: PgSearchPathPinQueryArgs
): Promise<QueryResult> {
  const { queryable, dbScope, pinSearchPathEachQuery, sql, params } = args;
  const [text, vals] = questionMarkParamsToDollarParams(sql, params);
  if (!pinSearchPathEachQuery) {
    if (vals.length > 0) {
      return queryable.query(text, vals);
    }
    return queryable.query(text);
  }
  if (isPgPool(queryable)) {
    const client = await queryable.connect();
    return withPgSession(client, () =>
      pgQueryOnPinnedSession(client, dbScope, text, vals)
    );
  }
  return pgQueryOnPinnedSession(queryable, dbScope, text, vals);
}

export type PgRawSearchPathPinQueryArgs = {
  queryable: PgExecutor;
  execQuery: PgExecutor['query'];
  dbScope: PostgresDbScope;
  pinSearchPathEachQuery: boolean;
  text: string;
  values?: unknown[] | undefined;
};

export function pgRawQueryWithSearchPathPin(
  args: PgRawSearchPathPinQueryArgs
): Promise<QueryResult> {
  return new Promise<QueryResult>((resolve) => {
    const { execQuery, dbScope, pinSearchPathEachQuery, text, values } = args;
    if (!pinSearchPathEachQuery) {
      if (values !== undefined && values.length > 0) {
        resolve(execQuery(text, values));
        return;
      }
      resolve(execQuery(text));
      return;
    }
    resolve(
      pgQueryOnPinnedSession({ query: execQuery }, dbScope, text, values ?? [])
    );
  });
}

export function wrapPgPoolWithSearchPathPin(
  pool: Pool,
  dbScope: PostgresDbScope
) {
  const sessions = new WeakMap<PoolClient, PgExecutor['query']>();
  async function checkout() {
    const client = await pool.connect();
    let query = sessions.get(client);
    if (!query) {
      query = serialPgQuery((text, values) =>
        pgQueryOnPinnedSession(client, dbScope, text, values ?? [])
      );
      sessions.set(client, query);
    }
    return leasePgQuery(query, client.release.bind(client));
  }
  function connect(): ReturnType<typeof checkout>;
  function connect(callback: PoolConnectCallback): void;
  function connect(
    callback?: PoolConnectCallback
  ): ReturnType<typeof checkout> | undefined {
    if (!callback) return checkout();
    void checkout().then(
      (client) => callback(undefined, client, client.release),
      (error: unknown) =>
        callback(
          error instanceof Error ? error : new Error(String(error)),
          undefined,
          () => undefined
        )
    );
    return undefined;
  }
  return {
    connect,
    query: adaptPgQuery(async (text, values) => {
      const client = await checkout();
      return withPgSession(client, () => client.query(text, values));
    }),
    end: pool.end.bind(pool),
    get totalCount() {
      return pool.totalCount ?? 0;
    },
  };
}

export type PgSessionTxControl = {
  readonly guard: <T>(run: () => Promise<T>) => Promise<T>;
  readonly seal: () => void;
  readonly closeAndDrain: () => Promise<void>;
  readonly isClosed: () => boolean;
  readonly firstTransientConflict: () => unknown;
};

export function createPgSessionTxControl(): PgSessionTxControl {
  let closed = false;
  let transientConflict: unknown;
  const inFlight = new Set<Promise<void>>();
  return {
    isClosed: () => closed,
    firstTransientConflict: () => transientConflict,
    seal: () => {
      closed = true;
    },
    guard: <T>(run: () => Promise<T>): Promise<T> => {
      if (closed) {
        return Promise.reject(
          new Error(
            'Transaction has already ended; queries are not permitted after transaction completion'
          )
        );
      }
      let p: Promise<T>;
      try {
        p = run();
      } catch (error) {
        p = Promise.reject(
          error instanceof Error ? error : new Error(String(error))
        );
      }
      const tracked = p.then(
        () => {
          inFlight.delete(tracked);
        },
        (error: unknown) => {
          if (transientConflict === undefined && isTransientConflict(error)) {
            transientConflict = error;
          }
          inFlight.delete(tracked);
        }
      );
      inFlight.add(tracked);
      return p;
    },
    closeAndDrain: async (): Promise<void> => {
      closed = true;
      for (let pass = 0; pass < 16 && inFlight.size > 0; pass += 1) {
        await Promise.all([...inFlight]);
      }
    },
  };
}

function execGuardedPgSql(
  poolClient: PgExecutor,
  control: PgSessionTxControl,
  sql: string,
  values?: readonly Value[]
) {
  return control.guard(async () => {
    const [text, vals] = questionMarkParamsToDollarParams(
      sql,
      values ? [...values] : undefined
    );
    return poolClient.query(text, vals);
  });
}

export function createPgSessionClient(
  poolClient: PgExecutor,
  dbScope: PostgresDbScope,
  control: PgSessionTxControl = createPgSessionTxControl()
): PostgresSqlClient {
  const runSql = (sql: string, values?: readonly Value[]) =>
    execGuardedPgSql(poolClient, control, sql, values);
  const self: PostgresSqlClient = {
    dbScope,
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: <T extends Record<string, unknown>>(query: Sql<T>): Promise<T[]> =>
      runSql(query.sql, query.values).then((res) => pgQueryRows(res, query)),
    run: (query: Sql<unknown>): Promise<RunResult> =>
      runSql(query.sql, query.values).then(pgRunResultFromQuery),
    prepare: <T extends Record<string, unknown>>(
      query: Sql<T>
    ): PreparedStatement<T> => ({
      query: (params?: Value[]) =>
        runSql(query.sql, params).then((res) => pgQueryRows(res, query)),
      run: (params?: Value[]) =>
        runSql(query.sql, params).then(pgRunResultFromQuery),
    }),
    transaction: <T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> =>
      new Promise<T>((resolve) => {
        if (control.isClosed()) {
          throw new Error(
            'Transaction has already ended; queries are not permitted after transaction completion'
          );
        }
        resolve(fn(self));
      }),
  };
  return self;
}
