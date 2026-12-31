import { describe, expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { sql } from '@platform/sql-shared/sql';
import {
  createNativeSqliteClient,
  type NativeSqlitePlugin,
} from '../src/wall-capacitor-sqlite';
import { createFakeNativePlugin } from './fake-native-sqlite';

type Phone = {
  readonly plugin: NativeSqlitePlugin;
  readonly statements: string[];
};

function openPhone(): Phone {
  const plugin = createFakeNativePlugin();
  const statements: string[] = [];
  return {
    statements,
    plugin: {
      ...plugin,
      execute: (options) => {
        statements.push(options.sql);
        return plugin.execute(options);
      },
    },
  };
}

const save = (db: Pick<SqlClient, 'run'>, name: string): Promise<unknown> =>
  db.run(sql`INSERT INTO saves (name) VALUES (${name})`);

const fail = (db: Pick<SqlClient, 'run'>): Promise<unknown> =>
  db.run(sql`INSERT INTO saves (name) VALUES (${null})`);

async function openPage({ plugin }: Phone): Promise<SqlClient> {
  const client = createNativeSqliteClient('saves', plugin);
  await client.connect();
  await client.run(
    sql`CREATE TABLE IF NOT EXISTS saves (place INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)`
  );
  return client;
}

async function namesIn(client: SqlClient): Promise<readonly string[]> {
  const rows = await client.query<{ name: string }>(
    sql`SELECT name FROM saves ORDER BY place ASC`
  );
  return rows.map(({ name }) => name);
}

async function holdOpen(client: SqlClient, steps: string[] = []) {
  const started = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();
  const saved = client.transaction(async (tx) => {
    steps.push('start');
    await save(tx, 'first half');
    started.resolve();
    await goOn.promise;
    steps.push('end');
    await save(tx, 'second half');
  });
  await started.promise;
  return { saved, goOn: () => goOn.resolve() };
}

const urgently = (client: SqlClient, name: string): Promise<unknown> =>
  client.transaction((tx) => save(tx, name), 'foreground-local-write');

test('a transaction is not tried again before its first try has ended', async () => {
  const client = await openPage(openPhone());
  const steps: string[] = [];
  const background = await holdOpen(client, steps);
  await urgently(client, 'urgent');
  steps.push('urgent');
  background.goOn();
  await background.saved;
  expect(steps).toEqual(['start', 'urgent', 'end', 'start', 'end']);
  expect(await namesIn(client)).toEqual([
    'urgent',
    'first half',
    'second half',
  ]);
});

test('a transaction of the background is saved however often a person interrupts it', async () => {
  const client = await openPage(openPhone());
  const attempts: (() => void)[] = [];
  const begun = ['once', 'twice', 'three times', 'four times'].map((often) => ({
    often,
    ...Promise.withResolvers<void>(),
  }));
  const background = client.transaction(async (tx) => {
    await save(tx, 'background');
    const release = Promise.withResolvers<void>();
    begun[attempts.length]?.resolve();
    attempts.push(release.resolve);
    await release.promise;
  });
  const urgent: Promise<unknown>[] = [];
  for (const [at, { promise, often }] of begun.entries()) {
    await promise;
    urgent.push(urgently(client, often));
    attempts[at]?.();
  }
  await Promise.all([background, ...urgent]);
  expect(await namesIn(client)).toEqual([
    'once',
    'twice',
    'three times',
    'background',
    'four times',
  ]);
});

const saveAPartThatFails = (tx: SqlClient): Promise<void> =>
  tx.transaction(async (part) => {
    await save(part, 'a part');
    await fail(part);
  });

describe('a transaction in which a statement failed', () => {
  test('sends nothing more', async () => {
    const phone = openPhone();
    const client = await openPage(phone);
    const saving = client.transaction(async (tx) => {
      await Promise.allSettled([fail(tx)]);
      await save(tx, 'the rest');
    });
    await expect(saving).rejects.toThrow('NOT NULL');
    expect(phone.statements.slice(-3)).toEqual([
      'BEGIN',
      'INSERT INTO saves (name) VALUES (?)',
      'ROLLBACK',
    ]);
    expect(await namesIn(client)).toEqual([]);
  });

  test('is saved when the part that failed was taken back', async () => {
    const client = await openPage(openPhone());
    await client.transaction(async (tx) => {
      await save(tx, 'before');
      await Promise.allSettled([saveAPartThatFails(tx)]);
      await save(tx, 'after');
    });
    expect(await namesIn(client)).toEqual(['before', 'after']);
  });
});

test('a page that was reloaded in the middle of a transaction can save', async () => {
  const phone = openPhone();
  await holdOpen(await openPage(phone));
  const client = await openPage(phone);
  await save(client, 'save');
  await client.transaction((tx) => save(tx, 'transaction'));
  expect(await namesIn(client)).toEqual(['save', 'transaction']);
});

test('a phone saves again after a reset that could not open the database', async () => {
  const phone = openPhone();
  const opened: string[] = [];
  const client = createNativeSqliteClient('saves', {
    ...phone.plugin,
    open: (options) => {
      opened.push(options.dbName);
      return phone.plugin.open(options);
    },
    reset: () => Promise.reject(new Error('unable to open database file')),
  });
  await client.connect();
  await client.connect();
  expect(opened).toHaveLength(1);
  await expect(client.resetDatabase()).rejects.toThrow('unable to open');
  await client.run(sql`CREATE TABLE saves (name TEXT)`);
  expect(opened).toHaveLength(2);
});

test('a transaction that is over takes no more statements', async () => {
  const client = await openPage(openPhone());
  const late: SqlClient[] = [];
  await client.transaction(async (tx) => {
    late.push(tx);
    await save(tx, 'in time');
  });
  for (const tx of late) {
    await expect(save(tx, 'late')).rejects.toThrow('has ended');
    await expect(
      tx.query(sql<{ one: number }>`SELECT 1 AS one`)
    ).rejects.toThrow('has ended');
  }
  expect(await namesIn(client)).toEqual(['in time']);
});
