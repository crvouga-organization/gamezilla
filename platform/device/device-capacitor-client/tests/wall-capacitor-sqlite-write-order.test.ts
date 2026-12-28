import { expect, test } from 'bun:test';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import { sql } from '@platform/sql-shared/sql';
import { createNativeSqliteClient } from '../src/wall-capacitor-sqlite';
import { createFakeNativePlugin } from './native-sqlite.fixture';

async function openMoves(dbName: string) {
  const client = createNativeSqliteClient(dbName, createFakeNativePlugin());
  await client.connect();
  await client.run(sql`CREATE TABLE moves (id TEXT)`);
  await client.run(sql`CREATE TABLE sync_engine_scope_meta (deleted_at TEXT)`);
  return {
    client,
    add: (id: string) => sql`INSERT INTO moves VALUES (${id})`,
    ids: async () => {
      const rows = await client.query<{ id: string }>(
        sql`SELECT id FROM moves ORDER BY rowid ASC`
      );
      return rows.map((row) => row.id);
    },
  };
}

// regression: ios-save-overtakes-queued-transaction
test('keeps a save, and closing, behind every background transaction asked for before it', async () => {
  const { client, add, ids } = await openMoves('order-test');
  await Promise.all([
    client.transaction((tx) => tx.run(add('1'))),
    client.transaction((tx) => tx.run(add('2'))),
    client.run(add('3')),
    client
      .prepare(sql<Record<string, never>>`INSERT INTO moves VALUES ('4')`)
      .run(),
  ]);
  expect(await ids()).toEqual(['1', '2', '3', '4']);

  const answers = await Promise.allSettled([
    client.transaction((tx) => tx.run(add('5'))),
    client.transaction((tx) => tx.run(add('6'))),
    client.disconnect(),
  ]);
  expect(answers.map(({ status }) => status)).toEqual([
    'fulfilled',
    'fulfilled',
    'fulfilled',
  ]);
});

// regression: ios-late-statement-runs-in-next-transaction
test('keeps what a preempted transaction still does out of the next transaction', async () => {
  const { client, add, ids } = await openMoves('late-statement-test');
  const started = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();
  const late = Promise.withResolvers<unknown>();
  let attempts = 0;
  const background = client.transaction(async (tx) => {
    attempts += 1;
    const isFirst = attempts === 1;
    await tx.run(add(`bg-${attempts}`));
    if (!isFirst) return;
    started.resolve();
    await goOn.promise;
    schedulePipelinedCommit(tx);
    await tx.run(add('late')).then(late.resolve, late.resolve);
  });
  await started.promise;
  await expect(
    client.transaction(async (tx) => {
      await tx.run(add('given up'));
      goOn.resolve();
      expect(String(await late.promise)).toContain('preempted');
      throw new Error('the person changed plans');
    }, 'foreground-local-write')
  ).rejects.toThrow('the person changed plans');
  await background;
  expect(await ids()).toEqual(['bg-2']);
  await client.disconnect();
});

// regression: ios-committed-transaction-applied-twice
test('applies a transaction once when an urgent write arrives after its commit was sent', async () => {
  const { client, add, ids } = await openMoves('commit-test');
  const sent = Promise.withResolvers<void>();
  const background = client.transaction(async (tx) => {
    const write = tx.run(add('bg'));
    schedulePipelinedCommit(tx);
    sent.resolve();
    await write;
  });
  await sent.promise;
  await client.transaction((tx) => tx.run(add('fg')), 'foreground-local-write');
  await background;
  expect(await ids()).toEqual(['bg', 'fg']);
  await client.disconnect();
});

// regression: ios-second-preemption-strands-waiting-write
test('answers a waiting bookkeeping write after its transaction was preempted twice', async () => {
  const { client, add, ids } = await openMoves('twice-preempted-test');
  const attempts = [
    Promise.withResolvers<void>(),
    Promise.withResolvers<void>(),
  ];
  let attempt = 0;
  const background = client.transaction(async (tx) => {
    await tx.run(add('bg'));
    const isLast = attempt === attempts.length;
    attempts[attempt]?.resolve();
    attempt += 1;
    if (!isLast) await new Promise(() => undefined);
  });
  const bookkeeping: Promise<unknown>[] = [];
  for (const { promise } of attempts) {
    await promise;
    bookkeeping.push(
      client.run(sql`UPDATE sync_engine_scope_meta SET deleted_at = ${'now'}`)
    );
    await client.transaction(
      (tx) => tx.run(add('fg')),
      'foreground-local-write'
    );
  }
  await background;
  await Promise.all(bookkeeping);
  expect(await ids()).toEqual(['fg', 'fg', 'bg']);
  await client.disconnect();
});
