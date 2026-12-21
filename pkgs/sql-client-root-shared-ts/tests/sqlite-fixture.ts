import { Database, type SQLQueryBindings } from 'bun:sqlite';
import type {
  SqlClient,
  SqlTransactionMode,
} from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql, Value } from '@pkgs/sql-root-shared-ts/sql';

function bind(value: Value): SQLQueryBindings {
  if (value == null) return null;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value instanceof Uint8Array
  )
    return value;
  throw new Error('expected a SQLite scalar');
}

function runSqlite<T>(operation: () => T): Promise<T> {
  try {
    return Promise.resolve(operation());
  } catch (error) {
    return Promise.reject(
      error instanceof Error ? error : new Error(String(error))
    );
  }
}

function toRunResult(result: {
  changes: number;
  lastInsertRowid: number | bigint;
}) {
  return {
    changes: result.changes,
    lastInsertRowid: Number(result.lastInsertRowid),
  };
}

export function accounts(seed: string) {
  const db = new Database(':memory:');
  db.run('PRAGMA foreign_keys=ON');
  db.run(
    'CREATE TABLE accounts (id TEXT PRIMARY KEY, balance INTEGER NOT NULL CHECK(balance>=0))'
  );
  db.run('INSERT INTO accounts (id,balance) VALUES (?,?)', [seed, 500]);
  const modes: (SqlTransactionMode | undefined)[] = [];
  const client: SqlClient = {
    connect: () =>
      runSqlite(() => {
        db.query('SELECT 1').get();
      }),
    disconnect: () =>
      runSqlite(() => {
        db.close();
      }),
    query: <T extends Record<string, unknown>>(q: Sql<T>) =>
      runSqlite(() =>
        db.query<T, SQLQueryBindings[]>(q.sql).all(...q.values.map(bind))
      ),
    run: (q) =>
      runSqlite(() => toRunResult(db.query(q.sql).run(...q.values.map(bind)))),
    prepare: <T extends Record<string, unknown>>(q: Sql<T>) => {
      const statement = db.prepare<T, SQLQueryBindings[]>(q.sql);
      return {
        query: (params: Value[] = []) =>
          runSqlite(() => statement.all(...params.map(bind))),
        run: (params: Value[] = []) =>
          runSqlite(() => toRunResult(statement.run(...params.map(bind)))),
      };
    },
    async transaction(body, mode) {
      modes.push(mode);
      db.run('BEGIN');
      try {
        const result = await body(client);
        db.run('COMMIT');
        return result;
      } catch (error) {
        db.run('ROLLBACK');
        throw error;
      }
    },
  };
  return { client, db, modes, [Symbol.dispose]: () => db.close() };
}
