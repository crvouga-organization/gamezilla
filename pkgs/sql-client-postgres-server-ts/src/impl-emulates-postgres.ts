import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { installEmulatesPostgresSqliteCompat } from '@pkgs/postgres-sqlite-compat-shared-ts/install-emulates-postgres';
import {
  encodeEmulatesPostgresSnapshotEnvelope,
  parseEmulatesPostgresSnapshotEnvelope,
} from '@pkgs/sql-client-postgres-shared-ts/emulates-postgres-snapshot';
import {
  postgresTransactionClause,
  readLastInsertRowid,
} from '@pkgs/sql-client-postgres-shared-ts/impl-pg-shared';
import { normalizePgInt8Rows } from '@pkgs/sql-client-postgres-shared-ts/normalize-pg-int8';
import type {
  Pool,
  PoolClient,
} from '@pkgs/sql-client-postgres-shared-ts/pg-types';
import {
  adaptPgQuery,
  leasePgQuery,
} from '@pkgs/sql-client-postgres-shared-ts/query-adapter';
import { repairEmulatesPostgresPgmmBigintSlots } from '@pkgs/sql-client-postgres-shared-ts/repair-pgmm-bigint-slots';
import type {
  PostgresSqlClient,
  PreparedStatement,
  RunResult,
  SqlClient,
  SqlTransactionMode,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { questionMarkParamsToDollarParams } from '@pkgs/sql-client-root-shared-ts/positional-params';
import type { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import {
  createPostgresDbScope,
  quotePgIdent,
} from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { createStatementCache } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql, Value } from '@pkgs/sql-root-shared-ts/sql';
import { Database, Snapshot } from 'emulates/postgres';
import { emulatesSession } from './emulates-session';
import { connectPoolAsync, type PinnedQuery } from './pool-adapter';

const emulatesStatement = createStatementCache((db: Database, text: string) =>
  db.prepare(text)
);

type EmulatesPostgresBind =
  | string
  | number
  | boolean
  | bigint
  | null
  | Uint8Array
  | Date;

type Row = Record<string, unknown>;

type ExecResult<T extends Row> = {
  rows: T[];
  rowCount: number;
};

export type EmulatesPostgresOpenOptions = {
  readonly now?: () => Date;
  readonly seed?: number | bigint;
  readonly dbScope?: PostgresDbScope;
  readonly installSqliteCompat?: boolean;
};

export type EmulatesPostgresSqlClientBundle = {
  readonly db: Database;
  readonly sqlClient: SqlClientImplEmulatesPostgres;
  readonly pool: Pool;
};

const RELPERSISTENCE_NOOP_SQL = "SELECT 'u' AS relpersistence";

function toBinds(values: readonly unknown[]): EmulatesPostgresBind[] {
  return values.map((v) => {
    if (v === undefined) return null;
    if (
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean' ||
      typeof v === 'bigint' ||
      v === null ||
      v instanceof Uint8Array ||
      v instanceof Date
    ) {
      return v;
    }
    return JSON.stringify(v);
  });
}

function emptyResult<T extends Row>(): ExecResult<T> {
  return { rows: [], rowCount: 0 };
}

function execOnDb<T extends Row = Row>(
  db: Database,
  sqlText: string,
  params?: readonly unknown[]
): ExecResult<T> {
  const [text, vals] = questionMarkParamsToDollarParams(sqlText, params);
  const trimmed = text.trim();
  if (/^DO\s+\$\$/i.test(trimmed)) {
    return execDoBlock<T>(db, trimmed);
  }
  const noop = tryEmulatesPostgresNoop<T>(trimmed, db, vals);
  if (noop !== null) return noop;
  const isSelect =
    /^\s*(select|with|show|values)\b/i.test(trimmed) ||
    /\breturning\b/i.test(trimmed);
  if (isSelect) {
    const rows = emulatesStatement(db, text).all<T>(...toBinds(vals));
    return { rows: normalizePgInt8Rows(rows), rowCount: rows.length };
  }
  if (vals.length === 0 && /;\s*\S/.test(trimmed)) {
    db.exec(text);
    return { rows: [], rowCount: db.changes };
  }
  const result = emulatesStatement(db, text).run(...toBinds(vals));
  return { rows: [], rowCount: result.rowCount };
}

function tryEmulatesPostgresNoop<T extends Row>(
  trimmed: string,
  db: Database,
  vals: readonly unknown[]
): ExecResult<T> | null {
  if (/\bSET\s+STORAGE\b/i.test(trimmed)) return emptyResult<T>();
  if (/ALTER\s+TABLE\s+\S+\s+SET\s*\(/i.test(trimmed)) return emptyResult<T>();
  if (/ALTER\s+TABLE\s+\S+\s+SET\s+(UN)?LOGGED\b/i.test(trimmed)) {
    return emptyResult<T>();
  }
  if (/\brelpersistence\b/i.test(trimmed) && /\bpg_class\b/i.test(trimmed)) {
    return {
      rows: emulatesStatement(db, RELPERSISTENCE_NOOP_SQL).all<T>(),
      rowCount: 1,
    };
  }
  if (/\bUNLOGGED\b/i.test(trimmed) && /^\s*CREATE\s+TABLE\b/i.test(trimmed)) {
    const simplified = trimmed.replace(/\bUNLOGGED\b/gi, '');
    db.prepare(simplified).run(...toBinds(vals));
    return { rows: [], rowCount: db.changes };
  }
  return null;
}

function execDoBlock<T extends Row>(
  db: Database,
  doSql: string
): ExecResult<T> {
  if (
    /DROP DEFAULT/i.test(doSql) &&
    /information_schema\.columns/i.test(doSql) &&
    /created_at/i.test(doSql)
  ) {
    return execDropDefaultDo<T>(db);
  }
  if (
    /DROP NOT NULL/i.test(doSql) &&
    /information_schema\.columns/i.test(doSql)
  ) {
    return execDropNotNullDo<T>(db, doSql);
  }
  throw new Error(
    `SqlClientImplEmulatesPostgres: unsupported DO $$ block (PL/pgSQL). Rewrite as plain SQL or expand in the adapter.\n${doSql.slice(0, 200)}`
  );
}

function execDropDefaultDo<T extends Row>(db: Database): ExecResult<T> {
  const rows = db.query<{ table_name: string; column_name: string }>(`
    SELECT c.table_name, c.column_name
    FROM information_schema.columns c
    WHERE c.table_schema = current_schema()
      AND c.column_name IN ('id', 'created_at', 'updated_at')
      AND c.column_default IS NOT NULL
  `);
  let changes = 0;
  for (const row of rows) {
    db.exec(
      `ALTER TABLE ${quotePgIdent(row.table_name)} ALTER COLUMN ${quotePgIdent(
        row.column_name
      )} DROP DEFAULT`
    );
    changes += 1;
  }
  return { rows: [], rowCount: changes };
}

function execDropNotNullDo<T extends Row>(
  db: Database,
  doSql: string
): ExecResult<T> {
  const tableMatch = /c\.table_name = '([a-z0-9_]+)'/.exec(doSql);
  if (tableMatch === null) {
    throw new Error(
      `SqlClientImplEmulatesPostgres: DROP NOT NULL DO missing table_name\n${doSql.slice(0, 200)}`
    );
  }
  const table = present(tableMatch[1], 'tableMatch[1]');
  const rows = db.query<{ column_name: string }>(`
    SELECT c.column_name
    FROM information_schema.columns c
    WHERE c.table_schema = current_schema()
      AND c.table_name = '${table}'
      AND c.is_nullable = 'NO'
      AND c.column_name <> 'id'
  `);
  let changes = 0;
  for (const row of rows) {
    db.exec(
      `ALTER TABLE ${quotePgIdent(table)} ALTER COLUMN ${quotePgIdent(
        row.column_name
      )} DROP NOT NULL`
    );
    changes += 1;
  }
  return { rows: [], rowCount: changes };
}

function queryOutsideTransaction<T extends Row>(
  db: Database,
  sqlText: string,
  params?: readonly unknown[]
): Promise<T[]> {
  return Promise.resolve(
    emulatesSession(db).statement(() => execOnDb<T>(db, sqlText, params).rows)
  );
}

function runOutsideTransaction(
  db: Database,
  sqlText: string,
  params?: readonly unknown[]
): Promise<RunResult> {
  return Promise.resolve(
    emulatesSession(db).statement(() => {
      const { rows, rowCount } = execOnDb(db, sqlText, params);
      return {
        changes: rowCount || db.changes,
        lastInsertRowid: readLastInsertRowid(rows),
      };
    })
  );
}

function rollbackAfterFailure(db: Database, failure: unknown): never {
  try {
    db.exec('ROLLBACK');
  } catch (rollbackError: unknown) {
    throw new AggregateError(
      [failure, rollbackError],
      'Transaction failed and its rollback also failed'
    );
  }
  throw failure;
}

function toQueryError(error: unknown): Error {
  return error instanceof Error
    ? error
    : new Error('Postgres query failed', { cause: error });
}

function runValueAsPromise<T>(work: () => T): Promise<T> {
  try {
    return Promise.resolve(work());
  } catch (err) {
    return Promise.reject(toQueryError(err));
  }
}

function createSessionClient(current: () => Database): SqlClient {
  const client: SqlClient = {
    connect: () =>
      new Promise<void>((resolve) => {
        current();

        resolve();
      }),
    disconnect: () =>
      new Promise<void>((resolve) => {
        current();

        resolve();
      }),
    query: <T extends Row>(query: Sql<T>): Promise<T[]> =>
      new Promise<T[]>((resolve) => {
        const db = current();
        const { rows } = execOnDb<T>(db, query.sql, query.values);
        resolve(rows);
      }),
    run: (query: Sql<unknown>): Promise<RunResult> =>
      new Promise<RunResult>((resolve) => {
        const db = current();
        const { rows, rowCount } = execOnDb(db, query.sql, query.values);
        resolve({
          changes: rowCount || db.changes,
          lastInsertRowid: readLastInsertRowid(rows),
        });
      }),
    prepare: <T extends Row>(query: Sql<T>): PreparedStatement<T> => {
      current();
      const statementSql = query.sql;
      return {
        query: (params?: Value[]) =>
          runValueAsPromise(
            () => execOnDb<T>(current(), statementSql, params).rows
          ),
        run: (params?: Value[]) =>
          new Promise((resolve) => {
            const db = current();
            const { rows, rowCount } = execOnDb(db, statementSql, params);
            resolve({
              changes: rowCount || db.changes,
              lastInsertRowid: readLastInsertRowid(rows),
            });
          }),
      };
    },
    transaction: <T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> =>
      new Promise<T>((resolve) => {
        current();
        resolve(fn(client));
      }),
  };
  return client;
}

export function adaptEmulatesPostgresAsPool(getDb: () => Database): Pool {
  const runQuery: PinnedQuery = (text, values) =>
    runValueAsPromise(() => execOnDb(getDb(), text, values ?? []));

  const drained = Promise.withResolvers<undefined>();
  let ended = false;
  let pending = 0;
  function admit() {
    if (ended) throw new Error('Postgres pool closed');
    const session = emulatesSession(getDb());
    pending++;
    return session;
  }
  function complete() {
    pending--;
    if (ended && pending === 0) drained.resolve(undefined);
  }
  const checkoutClient = async (): Promise<PoolClient> => {
    const release = await admit().acquire();
    return leasePgQuery(runQuery, () => {
      release();
      complete();
    });
  };
  const adapter = {
    connect: connectPoolAsync(checkoutClient),
    query: adaptPgQuery((text, values) =>
      admit()
        .run(() => runQuery(text, values))
        .finally(complete)
    ),
    end: () => {
      ended = true;
      if (pending === 0) drained.resolve(undefined);
      return drained.promise;
    },
    on: () => adapter,
    get totalCount() {
      return ended && !pending ? 0 : 1;
    },
    get idleCount() {
      return ended || pending ? 0 : 1;
    },
    get waitingCount() {
      return Math.max(0, pending - 1);
    },
  };
  return adapter;
}

function emulatesPostgresEngineOptions(options?: EmulatesPostgresOpenOptions) {
  return {
    seed: options?.seed ?? 1,
    ...(options?.now !== undefined ? { now: options.now } : {}),
  };
}

export class SqlClientImplEmulatesPostgres implements PostgresSqlClient {
  private db: Database | null;

  private constructor(
    db: Database,
    readonly dbScope: PostgresDbScope,
    private readonly openOptions: EmulatesPostgresOpenOptions | undefined
  ) {
    assert.defined(
      db,
      'SqlClientImplEmulatesPostgres requires an open Database'
    );
    assert.nonEmptyString(
      dbScope.schema,
      'SqlClientImplEmulatesPostgres requires a non-empty schema'
    );
    this.db = db;
  }

  static open(
    options?: EmulatesPostgresOpenOptions
  ): SqlClientImplEmulatesPostgres {
    const dbScope = options?.dbScope ?? createPostgresDbScope('public');
    const db = new Database(emulatesPostgresEngineOptions(options));
    if (options?.installSqliteCompat !== false) {
      installEmulatesPostgresSqliteCompat({ db });
    }
    return new SqlClientImplEmulatesPostgres(db, dbScope, options);
  }

  private requireDb(): Database {
    assert.ok(
      this.db != null,
      'SqlClientImplEmulatesPostgres: database is closed'
    );
    return this.db;
  }

  get rawDb(): Database {
    return this.requireDb();
  }

  connect(): Promise<void> {
    return runValueAsPromise(() => {
      try {
        this.requireDb().query('SELECT 1');
        if (this.dbScope.schema !== 'public')
          this.requireDb().exec(
            `SET search_path TO ${quotePgIdent(this.dbScope.schema)}`
          );
      } catch (err) {
        assert.ok(false, 'Database connection failed', { error: err });
      }
    });
  }

  disconnect(): Promise<void> {
    return runValueAsPromise(() => {
      if (this.db == null) return;
      emulatesSession(this.db).assertIdle();
      try {
        this.db.close();
      } catch (err) {
        assert.ok(false, 'Database disconnection failed', { error: err });
      } finally {
        this.db = null;
      }
    });
  }

  exportDatabaseBytes(): Uint8Array {
    return encodeEmulatesPostgresSnapshotEnvelope(
      this.requireDb().snapshot().encode()
    );
  }

  importDatabaseBytes(bytes: Uint8Array): void {
    assert.instanceOf(
      bytes,
      Uint8Array,
      'importDatabaseBytes requires a Uint8Array snapshot'
    );
    const prev = this.requireDb();
    emulatesSession(prev).assertIdle();
    const pgmm = parseEmulatesPostgresSnapshotEnvelope(bytes);
    const next = Snapshot.decode(pgmm).open(
      emulatesPostgresEngineOptions(this.openOptions)
    );
    repairEmulatesPostgresPgmmBigintSlots(next);
    this.db = next;
    prev.close();
    if (this.dbScope.schema !== 'public') {
      next.exec(`SET search_path TO ${quotePgIdent(this.dbScope.schema)}`);
    }
  }

  query<T extends Row>(query: Sql<T>): Promise<T[]> {
    return queryOutsideTransaction<T>(
      this.requireDb(),
      query.sql,
      query.values
    );
  }

  run(query: Sql<unknown>): Promise<RunResult> {
    return runOutsideTransaction(this.requireDb(), query.sql, query.values);
  }

  prepare<T extends Row>(query: Sql<T>): PreparedStatement<T> {
    const statementSql = query.sql;
    const db = this.requireDb();
    return {
      query: (params?: Value[]) =>
        queryOutsideTransaction<T>(db, statementSql, params),
      run: (params?: Value[]) =>
        runOutsideTransaction(db, statementSql, params),
    };
  }

  transaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    mode?: SqlTransactionMode
  ): Promise<T> {
    return new Promise<T>((resolve) => {
      resolve(
        emulatesSession(this.requireDb()).run(() =>
          this.executeTransaction(fn, mode)
        )
      );
    });
  }

  private async executeTransaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    mode: SqlTransactionMode | undefined
  ): Promise<T> {
    const db = this.requireDb();
    db.exec(`BEGIN ${postgresTransactionClause(mode)}`);
    let active = true;
    const current = () => {
      if (!active) throw new Error('Transaction closed');
      return db;
    };
    try {
      const result = await fn(createSessionClient(current));
      db.exec('COMMIT');
      return result;
    } catch (e) {
      rollbackAfterFailure(db, e);
    } finally {
      active = false;
    }
  }
}

export function createEmulatesPostgresSqlClient(
  options?: EmulatesPostgresOpenOptions
): EmulatesPostgresSqlClientBundle {
  const sqlClient = SqlClientImplEmulatesPostgres.open(options);
  const pool = adaptEmulatesPostgresAsPool(() => sqlClient.rawDb);
  return { db: sqlClient.rawDb, sqlClient, pool };
}
