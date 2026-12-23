import { Database } from 'bun:sqlite';
import { SqlClientImplPg } from '@pkgs/sql-client-postgres-shared-ts/impl-pg';
import { SqlClientImplPgClient } from '@pkgs/sql-client-postgres-shared-ts/impl-pg-client';
import type {
  Pool,
  PoolClient,
} from '@pkgs/sql-client-postgres-shared-ts/pg-types';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';

export const scope = createPostgresDbScope('billing');
type SessionOptions = {
  readonly pool?: boolean;
  readonly pin?: boolean;
  readonly pipeline?: boolean;
  readonly rollbackError?: Error;
  readonly onQuery?: (text: string) => Promise<void>;
};
export function session(options: SessionOptions = {}) {
  const store = new Database(':memory:');
  store.run(
    'CREATE TABLE balances(id INTEGER PRIMARY KEY, amount INTEGER NOT NULL CHECK(amount>=0))'
  );
  const calls: string[] = [];
  const releases: (Error | boolean | undefined)[] = [];
  const query = createQuery(store, options, calls);
  const end = () => {
    store.close();
    return Promise.resolve();
  };
  const connection: PoolClient = {
    query,
    release: (reason) => {
      releases.push(reason);
    },
  };
  const pool: Pool = {
    totalCount: 1,
    query,
    connect: () => Promise.resolve(connection),
    end,
  };
  const db = options.pool
    ? new SqlClientImplPg(pool, scope, options.pin)
    : new SqlClientImplPgClient(
        {
          query,
          end,
          connect: () => Promise.resolve(),
          pipeline: options.pipeline ?? false,
        },
        scope,
        options.pin
      );
  return {
    db,
    calls,
    releases,
    pool,
    store,
    [Symbol.dispose]: () => store.close(),
  };
}

function createQuery(
  store: Database,
  options: SessionOptions,
  calls: string[]
) {
  let aborted = false;
  const query = async (text: string, params: unknown[] = []) => {
    calls.push(text);
    await options.onQuery?.(text);
    if (/^(SET |CREATE SCHEMA)/.test(text)) return { rowCount: null };
    if (text.includes('current_schema()'))
      return { rows: [{ current_schema: scope.schema }], rowCount: 1 };
    if (text.startsWith('BEGIN')) {
      store.run('BEGIN');
      return { command: 'BEGIN', rowCount: null };
    }
    if (text === 'ROLLBACK' && options.rollbackError)
      throw options.rollbackError;
    if (text === 'COMMIT' || text === 'ROLLBACK') {
      const command = aborted ? 'ROLLBACK' : text;
      if (store.inTransaction) store.run(command);
      aborted = false;
      return { command, rowCount: null };
    }
    return execute(
      text,
      params.map((value) => {
        if (typeof value === 'string' || typeof value === 'number')
          return value;
        throw new Error('Unsupported balance parameter');
      })
    );
  };
  const execute = (text: string, params: (string | number)[]) => {
    try {
      const statement = store.query<
        Record<string, unknown>,
        (number | string)[]
      >(text.replace(/\$\d+/g, '?'));
      if (text.startsWith('SELECT') || text.includes('RETURNING')) {
        const rows = statement.all(...params);
        return { rows, rowCount: rows.length };
      }
      return { rowCount: statement.run(...params).changes };
    } catch (error) {
      aborted = store.inTransaction;
      throw error;
    }
  };

  return query;
}
