import { describe, expect, test } from 'bun:test';
import type {
  SqlClient,
  SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { openBatchFixture } from './sqlite-worker.fixture';

function save(db: Pick<SqlClient, 'run'>, name: string): Promise<unknown> {
  return db.run(sql`INSERT INTO saves (name) VALUES (${name})`);
}

async function openSaves() {
  const fixture = await openBatchFixture();
  const { client } = fixture;
  await client.run(
    sql`CREATE TABLE saves (place INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)`
  );
  return {
    client,
    transact: (name: string, mode?: SqlTransactionMode): Promise<unknown> =>
      client.transaction((tx) => save(tx, name), mode),
    names: async (): Promise<string[]> => {
      const rows = await client.query<{ name: string }>(
        sql`SELECT name FROM saves ORDER BY place ASC`
      );
      return rows.map(({ name }) => name);
    },
    [Symbol.asyncDispose]: fixture[Symbol.asyncDispose],
  };
}

async function holdOpen(client: SqlClient, name: string) {
  const started = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();
  const done = client.transaction(async (tx) => {
    await save(tx, name);
    started.resolve();
    await goOn.promise;
  });
  await started.promise;
  return { done, goOn: () => goOn.resolve() };
}

// regression: a-save-passes-an-earlier-transaction
describe('what one tab saves takes effect in the order it asked for', () => {
  test('a save waits for every transaction that was asked for before it', async () => {
    await using db = await openSaves();
    await Promise.all([
      db.transact('transaction 1'),
      db.transact('transaction 2'),
      save(db.client, 'save 3'),
    ]);
    expect(await db.names()).toEqual([
      'transaction 1',
      'transaction 2',
      'save 3',
    ]);
  });

  test('a prepared save waits as well', async () => {
    await using db = await openSaves();
    const prepared = db.client.prepare(
      sql<{ name: string }>`INSERT INTO saves (name) VALUES (${''})`
    );
    await Promise.all([
      db.transact('transaction 1'),
      db.transact('transaction 2'),
      prepared.run(['save 3']),
    ]);
    expect(await db.names()).toEqual([
      'transaction 1',
      'transaction 2',
      'save 3',
    ]);
  });

  test('a save stays behind a transaction that a person interrupted', async () => {
    await using db = await openSaves();
    const interrupted = await holdOpen(db.client, 'transaction 1');
    const urgent = db.transact('urgent 2', 'foreground-local-write');
    const last = save(db.client, 'save 3');
    await urgent;
    interrupted.goOn();
    await Promise.all([interrupted.done, last]);
    expect(await db.names()).toEqual(['urgent 2', 'transaction 1', 'save 3']);
  });

  test('a transaction stays behind one that a person interrupted', async () => {
    await using db = await openSaves();
    const interrupted = await holdOpen(db.client, 'transaction 1');
    const next = db.transact('transaction 2');
    await db.transact('urgent 3', 'foreground-local-write');
    interrupted.goOn();
    await Promise.all([interrupted.done, next]);
    expect(await db.names()).toEqual([
      'urgent 3',
      'transaction 1',
      'transaction 2',
    ]);
  });
});

test('what a person does stays behind an earlier save', async () => {
  await using db = await openSaves();
  const running = await holdOpen(db.client, 'transaction 1');
  const earlier = save(db.client, 'save 2');
  const urgent = db.transact('urgent 3', 'foreground-local-write');
  running.goOn();
  await Promise.all([running.done, earlier, urgent]);
  expect(await db.names()).toEqual(['transaction 1', 'save 2', 'urgent 3']);
});

test('a transaction of the background is saved however often a person interrupts it', async () => {
  await using db = await openSaves();
  const attempts: (() => void)[] = [];
  const begun = ['once', 'twice', 'three times', 'four times'].map((often) => ({
    often,
    ...Promise.withResolvers<void>(),
  }));
  const background = db.client.transaction(async (tx) => {
    await save(tx, 'background');
    const release = Promise.withResolvers<void>();
    begun[attempts.length]?.resolve();
    attempts.push(release.resolve);
    await release.promise;
  });
  const urgent: Promise<unknown>[] = [];
  for (const [at, { promise, often }] of begun.entries()) {
    await promise;
    urgent.push(db.transact(often, 'foreground-local-write'));
    attempts[at]?.();
  }
  await Promise.all([background, ...urgent]);
  expect(await db.names()).toEqual([
    'once',
    'twice',
    'three times',
    'background',
    'four times',
  ]);
});

// regression: prepared-statement-waits-for-its-own-transaction
test('a prepared statement of a transaction is part of that transaction', async () => {
  await using db = await openSaves();
  const found: string[] = [];
  const undone = db.client.transaction(async (tx) => {
    const insert = tx.prepare(
      sql<{ name: string }>`INSERT INTO saves (name) VALUES (${''})`
    );
    await insert.run(['first']);
    await insert.run(['second']);
    const rows = await tx
      .prepare<{ name: string }>(
        sql`SELECT name FROM saves WHERE name = ${'first'}`
      )
      .query();
    found.push(...rows.map(({ name }) => name));
    throw new Error('The person changed plans');
  });
  await expect(undone).rejects.toThrow('The person changed plans');
  expect(found).toEqual(['first']);
  expect(await db.names()).toEqual([]);
});
