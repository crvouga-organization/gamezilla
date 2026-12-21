import { expect, test } from 'bun:test';
import type { PostgresSqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { bindSqlDataSnapshot } from '@pkgs/sql-client-root-shared-ts/port';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { accounts } from './sqlite-fixture';

function catalog() {
  const source = accounts('original');
  const { db, client } = source;
  db.exec(`
    CREATE TABLE account_moves (id TEXT PRIMARY KEY,owner TEXT REFERENCES accounts(id),payload TEXT);
    INSERT INTO account_moves VALUES ('previous','original','[]');
    ATTACH DATABASE ':memory:' AS information_schema;
    CREATE TABLE information_schema.tables(table_schema TEXT, table_name TEXT, table_type TEXT);
    INSERT INTO information_schema.tables VALUES ('main','account_moves','BASE TABLE'),('main','accounts','BASE TABLE'),('other','secrets','BASE TABLE');
    CREATE TABLE information_schema.columns(table_schema TEXT, table_name TEXT, column_name TEXT, data_type TEXT, ordinal_position INTEGER);
    INSERT INTO information_schema.columns VALUES
      ('main','accounts','id','text',1),('main','accounts','balance','integer',2),
      ('main','account_moves','id','text',1),('main','account_moves','owner','text',2),('main','account_moves','payload','jsonb',3);
    CREATE TABLE pg_namespace (oid INTEGER,nspname TEXT);
    INSERT INTO pg_namespace VALUES (1,'main');
    CREATE TABLE pg_class (oid INTEGER,relname TEXT,relnamespace INTEGER);
    INSERT INTO pg_class VALUES (1,'account_moves',1),(2,'accounts',1);
    CREATE TABLE pg_constraint (conrelid INTEGER,confrelid INTEGER,contype TEXT);
    INSERT INTO pg_constraint VALUES (1,2,'f'),(1,1,'f');
 `);
  const writes: string[] = [];
  const pg: PostgresSqlClient = {
    ...client,
    dbScope: createPostgresDbScope('main'),
    transaction: (fn, mode) =>
      client.transaction(
        (tx) =>
          fn({
            ...tx,
            async run(q) {
              writes.push(q.sql);
              if (q.sql.startsWith('TRUNCATE')) {
                expect(q.sql).toBe(
                  'TRUNCATE TABLE "main"."account_moves", "main"."accounts" RESTART IDENTITY'
                );
                await tx.run(sql`DELETE FROM account_moves`);
                return tx.run(sql`DELETE FROM accounts`);
              }
              return tx.run(q);
            },
          }),
        mode
      ),
  };
  return { ...source, port: bindSqlDataSnapshot(pg), writes };
}

function ledger() {
  const rows = Array.from({ length: 201 }, (_, i) => [
    String(i),
    'player',
    { moves: ['e4', '♘f3'], ply: i },
  ]);
  return {
    version: 1 as const,
    tables: {
      accounts: { columns: ['id', 'balance'], rows: [['player', 700]] },
      account_moves: { columns: ['id', 'owner', 'payload'], rows },
    },
  };
}

test('PostgreSQL restore scopes its truncate, follows foreign keys and preserves JSON in multiple batches', async () => {
  using store = catalog();
  expect(await store.port.listUserTables()).toEqual([
    'account_moves',
    'accounts',
  ]);
  await store.port.loadData(ledger());
  expect(store.writes).toHaveLength(4);
  expect(
    store.db.query('SELECT count(*) AS n FROM account_moves').get()
  ).toEqual({ n: 201 });
  expect(
    store.db.query("SELECT payload FROM account_moves WHERE id='200'").get()
  ).toEqual({ payload: '{"moves":["e4","♘f3"],"ply":200}' });
  expect(
    (await store.port.dumpData({ tables: ['accounts', 'secrets'] })).tables
  ).toEqual({
    accounts: { columns: ['id', 'balance'], rows: [['player', 700]] },
  });
});

test('a last-batch uniqueness failure rolls back all earlier table replacements', async () => {
  using store = catalog();
  const before = await store.port.dumpData();
  const dump = ledger();
  dump.tables.account_moves.rows.push(['0', 'player', { moves: [], ply: 201 }]);
  await expect(store.port.loadData(dump)).rejects.toThrow(/unique/i);
  expect(await store.port.dumpData()).toEqual(before);
});

test('cyclic foreign keys are rejected before acquiring destructive locks', async () => {
  using store = catalog();
  store.db.run("INSERT INTO pg_constraint VALUES (2,1,'f')");
  await expect(store.port.loadData(ledger())).rejects.toThrow(
    'cyclic foreign-key'
  );
  expect(store.writes).toEqual([]);
});

test('invalid empty checkpoint tables cannot commit a truncate for a different schema', async () => {
  using store = catalog();
  const before = await store.port.dumpData();
  const dump = ledger();
  dump.tables.account_moves.rows = [];
  dump.tables.account_moves.columns = ['missing'];
  await expect(store.port.loadData(dump)).rejects.toThrow(
    'Unknown checkpoint column'
  );
  expect(await store.port.dumpData()).toEqual(before);
  dump.tables.account_moves.columns = ['id', 'owner', 'payload'];
  await store.port.loadData(dump);
  expect(
    store.db.query('SELECT count(*) AS n FROM account_moves').get()
  ).toEqual({ n: 0 });
});
