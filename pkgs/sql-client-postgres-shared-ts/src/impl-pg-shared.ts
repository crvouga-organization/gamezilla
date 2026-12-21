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
import { bigintToJsonSafe, normalizePgInt8Rows } from './normalize-pg-int8';
import type {
  Pool,
  PoolClient,
  PoolConnectCallback,
  QueryResult,
  QueryResultRow,
} from './pg-types';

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
  const first = rows?.[0];
  if (first !== undefined && first !== null && 'id' in first) {
    const id = first['id'];
    if (typeof id === 'number') return id;
    if (typeof id === 'bigint') {
      const n = bigintToJsonSafe(id);
      return typeof n === 'number' ? n : 0;
    }
    if (typeof id === 'string') return parseInt(id, 10) || 0;
  }
  return 0;
}

export function pgQueryRows<T extends QueryResultRow = QueryResultRow>(
  res: QueryResult<T>
): T[] {
  const integerColumns =
    res.fields?.filter((field) => field.dataTypeID === 20) ?? [];
  const rows = (res.rows ?? []).map((row) =>
    withInt8FieldsNormalized(row, integerColumns)
  );
  return normalizePgInt8Rows(rows);
}

function withInt8FieldsNormalized<T extends QueryResultRow>(
  row: T,
  integerColumns: readonly { readonly name: string }[]
): T {
  const overrides: QueryResultRow = {};
  for (const field of integerColumns) {
    const value = row[field.name];
    if (typeof value === 'string' && /^-?\d+$/.test(value)) {
      overrides[field.name] = bigintToJsonSafe(BigInt(value));
    }
  }
  return { ...row, ...overrides };
}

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

async function pgQueryOnPinnedSession<T extends QueryResultRow>(
  executor: PgExecutor,
  dbScope: PostgresDbScope,
  text: string,
  vals: readonly unknown[]
): Promise<QueryResult<T>> {
  await executor.query('BEGIN');
  try {
    await executor.query(
      `SET LOCAL search_path TO ${quotePgIdent(dbScope.schema)}`
    );
    const result =
      vals.length > 0
        ? await executor.query(text, [...vals])
        : await executor.query(text);
    await executor.query('COMMIT');
    return result;
  } catch (error: unknown) {
    try {
      await executor.query('ROLLBACK');
    } catch (rollbackError: unknown) {
      throw new AggregateError(
        [error, rollbackError],
        'Postgres query failed and transaction rollback also failed'
      );
    }
    throw error;
  }
}

export async function pgQueryWithOptionalSearchPathPin<
  T extends QueryResultRow = QueryResultRow,
>(args: PgSearchPathPinQueryArgs): Promise<QueryResult<T>> {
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
    try {
      return await pgQueryOnPinnedSession<T>(client, dbScope, text, vals);
    } finally {
      client.release();
    }
  }
  return pgQueryOnPinnedSession<T>(queryable, dbScope, text, vals);
}

export type PgRawSearchPathPinQueryArgs = {
  queryable: PgExecutor;
  execQuery: PgExecutor['query'];
  dbScope: PostgresDbScope;
  pinSearchPathEachQuery: boolean;
  text: string;
  values?: unknown[] | undefined;
};

export async function pgRawQueryWithSearchPathPin(
  args: PgRawSearchPathPinQueryArgs
): Promise<QueryResult> {
  const { execQuery, dbScope, pinSearchPathEachQuery, text, values } = args;
  if (!pinSearchPathEachQuery) {
    if (values !== undefined && values.length > 0) {
      return execQuery(text, values);
    }
    return execQuery(text);
  }
  return pgQueryOnPinnedSession(
    { query: execQuery },
    dbScope,
    text,
    values ?? []
  );
}

type PgQueryConfig = { readonly text: string; readonly values?: unknown[] };

function readPgQueryConfig(value: unknown): PgQueryConfig | undefined {
  if (value === null || typeof value !== 'object' || !('text' in value)) {
    return undefined;
  }
  const { text } = value;
  if (typeof text !== 'string') return undefined;
  const values = 'values' in value ? value.values : undefined;
  if (values === undefined) return { text };
  return Array.isArray(values) ? { text, values } : undefined;
}

function pinPgExecutorQuery(
  executor: PgExecutor,
  dbScope: PostgresDbScope
): PgExecutor['query'] {
  const execQuery = executor.query.bind(executor);
  return (...args: unknown[]) => {
    const first = args[0];
    if (typeof first === 'string') {
      const values = args[1];
      return pgRawQueryWithSearchPathPin({
        queryable: executor,
        execQuery,
        dbScope,
        pinSearchPathEachQuery: true,
        text: first,
        ...(Array.isArray(values) ? { values } : {}),
      });
    }
    const config = readPgQueryConfig(first);
    if (config !== undefined) {
      return pgRawQueryWithSearchPathPin({
        queryable: executor,
        execQuery,
        dbScope,
        pinSearchPathEachQuery: true,
        text: config.text,
        ...(config.values !== undefined ? { values: config.values } : {}),
      });
    }
    return execQuery(...args);
  };
}

export function wrapPgPoolWithSearchPathPin(
  pool: Pool,
  dbScope: PostgresDbScope
): Pool {
  const baseConnect = pool.connect.bind(pool);
  const wrapClient = (client: PoolClient): PoolClient => {
    client.query = pinPgExecutorQuery(client, dbScope);
    return client;
  };
  function connect(): Promise<PoolClient>;
  function connect(callback: PoolConnectCallback): void;
  function connect(
    callback?: PoolConnectCallback
  ): Promise<PoolClient> | undefined {
    if (callback === undefined) {
      return Promise.resolve(baseConnect()).then(wrapClient);
    }
    baseConnect((err, client, done) => {
      if (client !== undefined) wrapClient(client);
      callback(err, client, done);
    });
    return undefined;
  }
  pool.connect = connect;
  return pool;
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
        p = Promise.reject(error);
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
    connect: async () => {},
    disconnect: async () => {},
    query: <T extends Record<string, unknown>>(query: Sql<T>): Promise<T[]> =>
      runSql(query.sql, query.values).then((res) => pgQueryRows<T>(res)),
    run: (query: Sql<unknown>): Promise<RunResult> =>
      runSql(query.sql, query.values).then(pgRunResultFromQuery),
    prepare: <T extends Record<string, unknown>>(
      query: Sql<T>
    ): PreparedStatement<T> => ({
      query: (params?: Value[]) =>
        runSql(query.sql, params).then((res) => pgQueryRows<T>(res)),
      run: (params?: Value[]) =>
        runSql(query.sql, params).then(pgRunResultFromQuery),
    }),
    transaction: async <T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> => {
      if (control.isClosed()) {
        throw new Error(
          'Transaction has already ended; queries are not permitted after transaction completion'
        );
      }
      return fn(self);
    },
  };
  return self;
}
