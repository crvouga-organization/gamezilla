import { Database, type SQLQueryBindings } from 'bun:sqlite';
import { assert } from '@platform/assert-shared/singleton';
import type {
  PreparedStatement,
  RunResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { applySqliteConnectionPragmas } from '@platform/sql-client-sqlite-shared/connection-pragmas';
import { runLocalTransaction } from '@platform/sql-client-sqlite-shared/local-transaction';
import { createSerializedSqliteClient } from '@platform/sql-client-sqlite-shared/serialized-sqlite-client';
import type { Sql, Value } from '@platform/sql-shared/sql';

function toBunBinding(value: Value): SQLQueryBindings {
  if (value === undefined || value === null) return null;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  return assert.fail('SQLite binding must be a scalar or bytes', {
    valueType: typeof value,
  });
}

function toBunBindings(values: readonly Value[]): SQLQueryBindings[] {
  return values.map(toBunBinding);
}

export class SqlClientImplBunSqlite implements SqlClient {
  private readonly connection: SqlClient = {
    connect: () => this.connect(),
    disconnect: () => this.disconnect(),
    query: (query) => this.queryInConnection(query),
    run: (query) => this.runInConnection(query),
    prepare: (query) => this.prepareInConnection(query),
    transaction: (fn) => this.execTransaction(fn),
  };
  private readonly serialized = createSerializedSqliteClient(this.connection);
  query = this.serialized.query;
  run = this.serialized.run;
  prepare = this.serialized.prepare;
  transaction = this.serialized.transaction;

  constructor(private db: Database) {}

  static open(databasePath: string): SqlClientImplBunSqlite {
    const db = new Database(databasePath);
    return new SqlClientImplBunSqlite(db);
  }

  static openMemory(): SqlClientImplBunSqlite {
    return new SqlClientImplBunSqlite(new Database(':memory:'));
  }

  static openFromBytes(bytes: Uint8Array): SqlClientImplBunSqlite {
    return new SqlClientImplBunSqlite(Database.deserialize(bytes));
  }

  serializeBytes(): Uint8Array {
    const serialized = this.db.serialize();
    const size = serialized.byteLength;
    assert.nonNegativeInteger(
      size,
      'serialized SQLite byte length must be a nonnegative integer'
    );
    const copy = new Uint8Array(size);
    copy.set(serialized);
    return copy;
  }

  importBytes(bytes: Uint8Array): void {
    assert.nonNegativeInteger(
      bytes.byteLength,
      'imported SQLite byte length must be a nonnegative integer'
    );
    this.closeAfterStatementsFinish();
    this.db = Database.deserialize(bytes);
  }

  private closeAfterStatementsFinish(): void {
    this.db.close(false);
  }

  async connect(): Promise<void> {
    try {
      this.db.query('SELECT 1').get();
      await applySqliteConnectionPragmas(this);
    } catch (err) {
      assert.ok(false, 'Database connection failed', { error: err });
    }
  }

  disconnect(): Promise<void> {
    try {
      this.closeAfterStatementsFinish();
      return Promise.resolve();
    } catch (err) {
      assert.ok(false, 'Database disconnection failed', { error: err });
    }
  }

  private queryInConnection<T extends Record<string, unknown>>(
    query: Sql<T>
  ): Promise<T[]> {
    const rows = this.db
      .query<T, SQLQueryBindings[]>(query.sql)
      .all(...toBunBindings(query.values));
    return Promise.resolve(rows);
  }

  private runInConnection(query: Sql<unknown>): Promise<RunResult> {
    const result = this.db
      .query<unknown, SQLQueryBindings[]>(query.sql)
      .run(...toBunBindings(query.values));
    return Promise.resolve({
      changes: result.changes,
      lastInsertRowid: Number(result.lastInsertRowid),
    });
  }

  private prepareInConnection<T extends Record<string, unknown>>(
    query: Sql<T>
  ): PreparedStatement<T> {
    const stmt = this.db.query<T, SQLQueryBindings[]>(query.sql);
    return {
      query: (params?: Value[]) => {
        return Promise.resolve(
          stmt.all(...toBunBindings(params ?? query.values))
        );
      },
      run: (params?: Value[]) => {
        const result = stmt.run(...toBunBindings(params ?? query.values));
        return Promise.resolve({
          changes: result.changes,
          lastInsertRowid: Number(result.lastInsertRowid),
        });
      },
    };
  }

  private execTransaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
    return runLocalTransaction(
      this.connection,
      (statement) => this.db.run(statement),
      fn
    );
  }
}
