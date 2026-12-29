import { describe, expect, test } from 'bun:test';
import {
  type SqlClient,
  type SqlTransactionMode,
  schedulePipelinedCommit,
} from '@platform/sql-client-shared/interface';
import { sql } from '@platform/sql-shared/sql';
import {
  createNativeSqliteClient,
  type NativeSqlitePlugin,
} from '../src/wall-capacitor-sqlite';
import { createFakeNativePlugin } from './fake-native-sqlite';

function save(db: Pick<SqlClient, 'run'>, name: string): Promise<unknown> {
  return db.run(sql`INSERT INTO saves (name) VALUES (${name})`);
}

async function openSaves(
  plugin: NativeSqlitePlugin = createFakeNativePlugin()
) {
  const client = createNativeSqliteClient('saves', plugin);
  await client.connect();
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
    [Symbol.asyncDispose]: () => client.disconnect(),
  };
}

function signal() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { reached: promise, reach: () => resolve() };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
}

// regression: native-save-passes-an-earlier-transaction
test('a save waits for every transaction that was asked for before it', async () => {
  await using db = await openSaves();
  await Promise.all([
    db.transact('transaction 1'),
    db.transact('transaction 2'),
    save(db.client, 'save 3'),
    db.client
      .prepare(sql<{ name: string }>`INSERT INTO saves (name) VALUES (${''})`)
      .run(['save 4']),
  ]);
  expect(await db.names()).toEqual([
    'transaction 1',
    'transaction 2',
    'save 3',
    'save 4',
  ]);
});

// regression: interrupted-work-writes-into-the-next-transaction
describe('a background transaction that a person interrupted', () => {
  test('writes nothing into the change of that person', async () => {
    await using db = await openSaves();
    const [started, interrupted] = [signal(), signal()];
    const background = db.client.transaction(async (tx) => {
      await save(tx, 'background 1');
      started.reach();
      await interrupted.reached;
      await save(tx, 'background 2');
    });
    await started.reached;
    await db.client.transaction(async (tx) => {
      await save(tx, 'urgent 1');
      interrupted.reach();
      await settle();
      await save(tx, 'urgent 2');
    }, 'foreground-local-write');
    await background;
    expect(await db.names()).toEqual([
      'urgent 1',
      'urgent 2',
      'background 1',
      'background 2',
    ]);
  });

  test('does not save half of the change of that person', async () => {
    await using db = await openSaves();
    const [started, interrupted] = [signal(), signal()];
    const background = db.client.transaction(async (tx) => {
      await save(tx, 'background');
      started.reach();
      await interrupted.reached;
      schedulePipelinedCommit(tx);
    });
    await started.reached;
    const undone = db.client.transaction(async (tx) => {
      await save(tx, 'first half');
      interrupted.reach();
      await settle();
      throw new Error('The person changed plans');
    }, 'foreground-local-write');
    await expect(undone).rejects.toThrow('The person changed plans');
    await background;
    expect(await db.names()).toEqual(['background']);
  });
});

test('an interrupted background transaction is not repeated when its commit was already sent', async () => {
  await using db = await openSaves();
  const [sent, answered] = [signal(), signal()];
  let runs = 0;
  const background = db.client.transaction(async (tx) => {
    runs += 1;
    const saved = save(tx, 'background');
    schedulePipelinedCommit(tx);
    sent.reach();
    await answered.reached;
    await saved;
  });
  await sent.reached;
  const urgent = db.transact('urgent', 'foreground-local-write');
  answered.reach();
  await Promise.all([background, urgent]);
  expect(runs).toBe(1);
  expect(await db.names()).toEqual(['background', 'urgent']);
});

test('every attempt has a client of its own, so nothing known about one is used for another', async () => {
  await using db = await openSaves();
  const seen = new Set<SqlClient>();
  const started = signal();
  const background = db.client.transaction(async (tx) => {
    seen.add(tx);
    await save(tx, 'background');
    started.reach();
    await settle();
  });
  await started.reached;
  await db.client.transaction(async (tx) => {
    seen.add(tx);
  }, 'foreground-local-write');
  await background;
  expect(seen.size).toBe(3);
});

// regression: waiting-work-reached-an-emptied-native-database
describe('a database that is emptied', () => {
  const REFUSED: PromiseRejectedResult = {
    status: 'rejected',
    reason: new Error('Native SQLite database reset'),
  };

  test('is given nothing that still waited', async () => {
    const { client } = await openSaves();
    const [started, goOn] = [signal(), signal()];
    const running = client.transaction(async (tx) => {
      await save(tx, 'transaction 1');
      started.reach();
      await goOn.reached;
    });
    await started.reached;
    const waiting = Promise.allSettled([
      client.transaction((tx) => save(tx, 'transaction 2')),
      save(client, 'save 3'),
    ]);
    const emptied = client.resetDatabase();
    expect(await waiting).toEqual([REFUSED, REFUSED]);
    goOn.reach();
    await Promise.all([running, emptied]);
    await expect(save(client, 'save 4')).rejects.toThrow('no such table');
  });

  test('is not given an interrupted transaction again', async () => {
    const { client } = await openSaves();
    const [started, interrupted] = [signal(), signal()];
    let attempts = 0;
    const background = client.transaction(async (tx) => {
      attempts += 1;
      await save(tx, 'background');
      started.reach();
      await interrupted.reached;
    });
    const outcome = Promise.allSettled([background]);
    await started.reached;
    const urgent = client.transaction(async (tx) => {
      await save(tx, 'urgent');
    }, 'foreground-local-write');
    const emptied = client.resetDatabase();
    interrupted.reach();
    await Promise.all([urgent, emptied]);
    expect(await outcome).toEqual([REFUSED]);
    expect(attempts).toBe(1);
  });
});

// regression: undone-transaction-reports-success
test('a transaction with a failed statement does not claim that it was saved', async () => {
  await using db = await openSaves();
  const undone = db.client.transaction(async (tx) => {
    await save(tx, 'first');
    await tx
      .run(sql`INSERT INTO saves (name) VALUES (${null})`)
      .catch(() => undefined);
  });
  await expect(undone).rejects.toThrow('rolled back after a failed statement');
  expect(await db.names()).toEqual([]);
});

// regression: failed-early-commit-blocks-the-database
test('a commit that failed leaves the database ready for the next transaction', async () => {
  const plugin = createFakeNativePlugin();
  let isFull = true;
  await using db = await openSaves({
    ...plugin,
    async execute(options) {
      if (isFull && options.sql === 'COMMIT') {
        isFull = false;
        throw new Error('database or disk is full');
      }
      return plugin.execute(options);
    },
  });
  const lost = db.client.transaction(async (tx) => {
    const saved = save(tx, 'lost');
    schedulePipelinedCommit(tx);
    await saved;
  });
  await expect(lost).rejects.toThrow('database or disk is full');
  await db.transact('kept');
  expect(await db.names()).toEqual(['kept']);
});
