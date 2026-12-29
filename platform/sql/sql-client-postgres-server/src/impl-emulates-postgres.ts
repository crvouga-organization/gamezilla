import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { installEmulatesPostgresSqliteCompat } from '@platform/postgres-sqlite-compat-shared/install-emulates-postgres';
import {
  encodeEmulatesPostgresSnapshotEnvelope,
  parseEmulatesPostgresSnapshotEnvelope,
} from '@platform/sql-client-postgres-shared/emulates-postgres-snapshot';
import {
  postgresTransactionClause,
  readLastInsertRowid,
} from '@platform/sql-client-postgres-shared/impl-pg-shared';
import { normalizePgInt8Rows } from '@platform/sql-client-postgres-shared/normalize-pg-int8';
import type {
  Pool,
  PoolClient,
} from '@platform/sql-client-postgres-shared/pg-types';
import {
  adaptPgQuery,
  leasePgQuery,
} from '@platform/sql-client-postgres-shared/query-adapter';
import { repairEmulatesPostgresPgmmBigintSlots } from '@platform/sql-client-postgres-shared/repair-pgmm-bigint-slots';
import type {
  PostgresSqlClient,
  PreparedStatement,
  RunResult,
  SqlClient,
  SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import { questionMarkParamsToDollarParams } from '@platform/sql-client-shared/positional-params';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import {
  createPostgresDbScope,
  quotePgIdent,
} from '@platform/sql-client-shared/postgres-db-scope';
import { createStatementCache } from '@platform/sql-client-shared/statement-cache';
import type { Sql, Value } from '@platform/sql-shared/sql';
import { Database, Snapshot } from 'emulates/postgres';
import { deliverTimes, emulatesSession } from './emulates-session';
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

function isRowOf<T extends Row>(row: Row): row is T {
  return typeof row === 'object';
}

function selectOnDb<T extends Row>(
  db: Database,
  text: string,
  vals: readonly unknown[]
): ExecResult<T> {
  const found = emulatesStatement(db, text).result(...toBinds(vals));
  const rows: Row[] = normalizePgInt8Rows(found.rows);
  deliverTimes(rows, found);
  return { rows: rows.filter(isRowOf<T>), rowCount: rows.length };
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
  if (isSelect) return selectOnDb<T>(db, text, vals);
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

function createSessionClient(
  current: () => Database,
  dbScope: PostgresDbScope
): PostgresSqlClient {
  const client: PostgresSqlClient = {
    dbScope,
    connect: async () => {
      current();
    },
    disconnect: async () => {
      current();
    },
    query: async <T extends Row>(query: Sql<T>): Promise<T[]> => {
      const db = current();
      const { rows } = execOnDb<T>(db, query.sql, query.values);
      return rows;
    },
    run: async (query: Sql<unknown>): Promise<RunResult> => {
      const db = current();
      const { rows, rowCount } = execOnDb(db, query.sql, query.values);
      return {
        changes: rowCount || db.changes,
        lastInsertRowid: readLastInsertRowid(rows),
      };
    },
    prepare: <T extends Row>(query: Sql<T>): PreparedStatement<T> => {
      current();
      const statementSql = query.sql;
      return {
        query: async (params?: Value[]) => {
          const db = current();
          const { rows } = execOnDb<T>(db, statementSql, params);
          return rows;
        },
        run: async (params?: Value[]) => {
          const db = current();
          const { rows, rowCount } = execOnDb(db, statementSql, params);
          return {
            changes: rowCount || db.changes,
            lastInsertRowid: readLastInsertRowid(rows),
          };
        },
      };
    },
    transaction: async <T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> => {
      current();
      return fn(client);
    },
  };
  return client;
}

export function adaptEmulatesPostgresAsPool(getDb: () => Database): Pool {
  const runQuery: PinnedQuery = (text, values) => {
    try {
      const { rows, rowCount } = execOnDb(getDb(), text, values ?? []);
      return Promise.resolve({ rows, rowCount });
    } catch (err) {
      return Promise.reject(err);
    }
  };

  const drained = Promise.withResolvers<void>();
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
    if (ended && pending === 0) drained.resolve();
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
      if (pending === 0) drained.resolve();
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

  async connect(): Promise<void> {
    try {
      this.requireDb().query('SELECT 1');
      if (this.dbScope.schema !== 'public') {
        this.requireDb().exec(
          `SET search_path TO ${quotePgIdent(this.dbScope.schema)}`
        );
      }
    } catch (err) {
      assert.ok(false, 'Database connection failed', { error: err });
    }
  }

  async disconnect(): Promise<void> {
    if (this.db == null) return;
    emulatesSession(this.db).assertIdle();
    try {
      this.db.close();
    } catch (err) {
      assert.ok(false, 'Database disconnection failed', { error: err });
    } finally {
      this.db = null;
    }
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

  async transaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    mode?: SqlTransactionMode
  ): Promise<T> {
    return emulatesSession(this.requireDb()).run(() =>
      this.executeTransaction(fn, mode)
    );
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
      const result = await fn(createSessionClient(current, this.dbScope));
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
