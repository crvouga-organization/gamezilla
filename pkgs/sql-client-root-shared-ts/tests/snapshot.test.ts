import { expect, test } from 'bun:test';
import {
  encodeSqlDumpCell,
  toBindValue,
} from '@pkgs/sql-client-root-shared-ts/cell-codec';
import { SqlClientImplAgnostic } from '@pkgs/sql-client-root-shared-ts/impl-agnostic';
import {
  dumpData,
  listUserTables,
  loadData,
} from '@pkgs/sql-client-root-shared-ts/port';
import {
  executeSqlStatements,
  runSqlStatements,
  runWithSqlSavepoint,
  SQL_BATCH_LIMIT,
} from '@pkgs/sql-client-root-shared-ts/statements';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { accounts } from './sqlite-fixture';

test('restoring a filtered application snapshot preserves Unicode, nulls, empty tables and unrelated data', async () => {
  using source = accounts('Zoë');
  const client = new SqlClientImplAgnostic(
    new SqlClientImplAgnostic(source.client)
  );
  await client.run(sql`CREATE TABLE notes (id TEXT PRIMARY KEY, memo TEXT)`);
  await client.run(sql`CREATE TABLE jobs (id TEXT PRIMARY KEY, due INTEGER)`);
  await client.run(sql`INSERT INTO notes VALUES ('one','♘f3'),('two',NULL)`);
  expect(await listUserTables(client)).toEqual(['accounts', 'jobs', 'notes']);
  const dump = await dumpData(client, { tables: ['notes', 'jobs', 'missing'] });
  expect(dump.tables).toEqual({
    jobs: { columns: ['due', 'id'], rows: [] },
    notes: {
      columns: ['id', 'memo'],
      rows: [
        ['one', '♘f3'],
        ['two', null],
      ],
    },
  });
  await client.run(sql`DELETE FROM notes`);
  await client.run(sql`INSERT INTO jobs VALUES ('job', 9)`);
  await client.run(sql`UPDATE accounts SET balance=601`);
  await loadData(client, dump);
  expect(await dumpData(client, { tables: ['jobs', 'notes'] })).toEqual(dump);
  expect(
    await client.query(
      sql<{ id: string; balance: number }>`SELECT * FROM accounts`
    )
  ).toEqual([{ id: 'Zoë', balance: 601 }]);
});

test('a rejected checkpoint cannot commit an earlier table or clear the destination', async () => {
  using source = accounts('original');
  const { client } = source;
  await client.run(sql`CREATE TABLE receipts (id TEXT PRIMARY KEY)`);
  await client.run(sql`INSERT INTO receipts VALUES ('original receipt')`);
  const before = await dumpData(client);
  await expect(
    loadData(client, {
      version: 1,
      tables: {
        accounts: { columns: ['id', 'balance'], rows: [['replacement', 4]] },
        receipts: { columns: ['id'], rows: [['duplicate'], ['duplicate']] },
      },
    })
  ).rejects.toThrow(/unique/i);
  expect(await dumpData(client)).toEqual(before);
  expect(source.db.query('PRAGMA foreign_keys').get()).toEqual({
    foreign_keys: 1,
  });
});

test('restore rejects broken references without leaking the temporary foreign key mode', async () => {
  using source = accounts('original');
  const { client } = source;
  await client.run(
    sql`CREATE TABLE receipts (id TEXT PRIMARY KEY,account_id TEXT REFERENCES accounts(id))`
  );
  await client.run(sql`INSERT INTO receipts VALUES ('one','original')`);
  const before = await dumpData(client);
  await expect(
    loadData(client, {
      version: 1,
      tables: {
        accounts: { columns: ['id', 'balance'], rows: [['different', 100]] },
      },
    })
  ).rejects.toThrow(/foreign key/i);
  expect(await dumpData(client)).toEqual(before);
  source.db.run('PRAGMA foreign_keys=OFF');
  await loadData(client, before);
  expect(source.db.query('PRAGMA foreign_keys').get()).toEqual({
    foreign_keys: 0,
  });
});

test('inconsistent dump row widths are rejected before deleting existing data', async () => {
  using source = accounts('original');
  const receipt = {
    columns: ['id', 'balance'],
    rows: [['replacement', 9, 'unexpected']],
  };
  await expect(
    loadData(source.client, { version: 1, tables: { accounts: receipt } })
  ).rejects.toThrow(/width/);
  expect(source.db.query('SELECT * FROM accounts').all()).toEqual([
    { id: 'original', balance: 500 },
  ]);
});

test('snapshot cells retain nested data and exact representations for non-JSON types', () => {
  const payload = JSON.parse('{"__proto__":{"label":"safe"},"active":true}');
  const value = encodeSqlDumpCell({
    payload,
    bytes: new Uint8Array([0, 255]),
    date: new Date(0),
    values: [null, undefined, 1n, Infinity, 42],
  });
  expect(JSON.stringify(value)).toBe(
    '{"payload":{"__proto__":{"label":"safe"},"active":true},"bytes":"AP8=","date":"1970-01-01T00:00:00.000Z","values":[null,null,"1","Infinity",42]}'
  );
  expect(JSON.stringify(toBindValue(value))).toBe(JSON.stringify(value));
  expect(toBindValue(['x', 'y'])).toEqual(['x', 'y']);
});

test('statement batches preserve order, reject on the failing chunk and roll back the whole transaction', async () => {
  using source = accounts('A');
  const { client } = source;
  const attempted: number[] = [];
  const statements = Array.from(
    { length: SQL_BATCH_LIMIT + 4 },
    (_, i) => sql`INSERT INTO accounts VALUES (${'A' + String(i)},${i})`
  );
  await expect(
    client.transaction(async (tx) => {
      return runSqlStatements(
        {
          run: (q) => tx.run(q),
          runBatch: async (chunk) => {
            attempted.push(chunk.length);
            await runSqlStatements(tx, chunk);
            if (attempted.length === 2) throw new Error('storage unavailable');
          },
        },
        statements
      );
    })
  ).rejects.toThrow('storage unavailable');
  expect(attempted).toEqual([SQL_BATCH_LIMIT, 4]);
  const results = await executeSqlStatements(client, [
    { kind: 'run', text: 'UPDATE accounts SET balance=balance-4' },
    { kind: 'query', text: 'SELECT * FROM accounts' },
  ]);
  expect(results).toMatchObject([
    { kind: 'changes', changes: 1 },
    { kind: 'rows', rows: [{ id: 'A', balance: 496 }] },
  ]);
});

test('a failed savepoint rolls back only its own updates and rejects unsafe savepoint names', async () => {
  using source = accounts('A');
  const { client } = source;
  const failures: unknown[] = [];
  await client.transaction(async (tx) => {
    const point = {
      tx,
      name: 'receipt',
      run: async () => {
        await tx.run(sql`UPDATE accounts SET balance=99`);
        await tx.run(sql`UPDATE accounts SET balance=-1`);
      },
      onRollback: (error: unknown) =>
        new Promise<void>((resolve) => {
          failures.push(error);

          resolve();
        }),
    };
    expect(await runWithSqlSavepoint(point)).toBe(false);
    await expect(
      runWithSqlSavepoint({ ...point, name: 'unsafe space' })
    ).rejects.toThrow();
    expect(
      await runWithSqlSavepoint({
        ...point,
        run: async () => {
          await tx.run(sql`UPDATE accounts SET balance=balance+1`);
        },
      })
    ).toBe(true);
  });
  expect(failures).toHaveLength(1);
  expect(source.db.query('SELECT balance FROM accounts').get()).toEqual({
    balance: 501,
  });
});

test('restoring a duplicate column dump fails before touching the destination', async () => {
  using source = accounts('original');
  await expect(
    loadData(source.client, {
      version: 1,
      tables: { accounts: { columns: ['id', 'id'], rows: [] } },
    })
  ).rejects.toThrow('Invalid checkpoint columns');
  expect(source.db.query('SELECT balance FROM accounts').get()).toEqual({
    balance: 500,
  });
});

test('a partial restore inside a transaction never cascades deletion into an omitted child', async () => {
  using source = accounts('A');
  const { client } = source;
  await client.run(
    sql`CREATE TABLE receipts(id TEXT PRIMARY KEY, owner TEXT REFERENCES accounts(id) ON DELETE CASCADE)`
  );
  await client.run(sql`INSERT INTO receipts VALUES ('r1','A')`);
  const before = await dumpData(client);
  await client.transaction(async (tx) => {
    await expect(
      loadData(tx, {
        version: 1,
        tables: {
          accounts: { columns: ['id', 'balance'], rows: [['A', 600]] },
        },
      })
    ).rejects.toThrow('receipts');
    expect(await dumpData(tx)).toEqual(before);
  });
});

test('a restore joins an existing SQLite transaction, validates all tables, and preserves the caller rollback', async () => {
  using source = accounts('A');
  const { client } = source;
  await client.run(
    sql`CREATE TABLE a_moves(id TEXT PRIMARY KEY, owner TEXT REFERENCES accounts(id))`
  );
  await client.run(sql`INSERT INTO a_moves VALUES ('r1','A')`);
  const before = await dumpData(client);
  await client
    .transaction(async (tx) => {
      await loadData(tx, { version: 1, tables: {} });
      await loadData(tx, {
        version: 1,
        tables: {
          accounts: { columns: ['id', 'balance'], rows: [['B', 600]] },
          a_moves: { columns: ['id', 'owner'], rows: [['r2', 'B']] },
        },
      });
      expect(source.db.query('SELECT owner FROM a_moves').get()).toEqual({
        owner: 'B',
      });
      throw new Error('caller abort');
    })
    .then(
      () => expect.unreachable(),
      (error: unknown) =>
        expect(error).toMatchObject({ message: 'caller abort' })
    );
  expect(await dumpData(client)).toEqual(before);
});

test('an empty checkpoint for the wrong schema cannot erase SQLite rows', async () => {
  using store = accounts('A');
  await expect(
    loadData(store.client, {
      version: 1,
      tables: { accounts: { columns: ['absent'], rows: [] } },
    })
  ).rejects.toThrow('Unknown checkpoint column');
  expect(store.db.query('SELECT id FROM accounts').get()).toEqual({ id: 'A' });
});
