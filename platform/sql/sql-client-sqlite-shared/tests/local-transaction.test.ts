import { afterEach, describe, expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';

const table = sql`CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL)`;
const insert = (id: number) =>
  sql<
    Record<string, never>
  >`INSERT INTO notes (id, text) VALUES (${id}, ${'note'})`;
const ids = sql<{ id: number }>`SELECT id FROM notes ORDER BY id`;

const open: SqlClient[] = [];
afterEach(async () => {
  for (const client of open.splice(0)) await client.disconnect();
});

async function openNotes(): Promise<SqlClient> {
  const client = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  open.push(client);
  await client.connect();
  await client.run(table);
  await client.run(insert(1));
  return client;
}

describe('a transaction of a local database', () => {
  test('is undone when a statement failed and nobody listened', async () => {
    const client = await openNotes();
    const saving = client.transaction(async (tx) => {
      await tx.run(insert(2));
      await Promise.allSettled([tx.run(insert(1))]);
    });
    await expect(saving).rejects.toThrow('rolled back');
    expect(await client.query(ids)).toEqual([{ id: 1 }]);
  });

  test('answers everything after the first failure with that failure', async () => {
    const client = await openNotes();
    const answers: PromiseSettledResult<unknown>[] = [];
    const saving = client.transaction(async (tx) => {
      answers.push(
        ...(await Promise.allSettled([
          tx.run(insert(1)),
          tx.run(insert(2)),
          tx.query(ids),
          tx.prepare(insert(3)).run(),
        ]))
      );
    });
    await expect(saving).rejects.toThrow('rolled back');
    const reasons = answers.map((answer) =>
      answer.status === 'rejected' ? answer.reason : null
    );
    expect(String(reasons[0])).toMatch(/unique/i);
    expect(new Set(reasons).size).toBe(1);
    expect(await client.query(ids)).toEqual([{ id: 1 }]);
  });

  test('takes nothing after its end', async () => {
    const client = await openNotes();
    const kept: SqlClient[] = [];
    await client.transaction(async (tx) => {
      kept.push(tx);
      await tx.run(insert(2));
    });
    const [tx] = kept;
    if (tx === undefined) throw new Error('the transaction never ran');
    await expect(tx.run(insert(3))).rejects.toThrow('over');
    await expect(tx.query(ids)).rejects.toThrow('over');
    expect(await client.query(ids)).toEqual([{ id: 1 }, { id: 2 }]);
  });

  test('uses the values of a prepared statement when it gets no others', async () => {
    const client = await openNotes();
    await client.transaction(async (tx) => {
      await tx.prepare(insert(2)).run();
      await tx.prepare(insert(2)).run([3, 'other']);
    });
    await client.prepare(insert(4)).run();
    expect(await client.query(ids)).toEqual([1, 2, 3, 4].map((id) => ({ id })));
  });
});
