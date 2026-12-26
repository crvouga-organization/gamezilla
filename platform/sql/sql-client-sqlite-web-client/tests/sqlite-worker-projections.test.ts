import { expect, test } from 'bun:test';
import { queryProjector } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { insertRow, openBatchFixture } from './sqlite-worker.fixture';

async function seedRows(db: Awaited<ReturnType<typeof openBatchFixture>>) {
  await db.client.transaction(async (tx) => {
    for (let id = 1; id <= 2000; id++) {
      await tx.run(
        sql`INSERT INTO batch_rows (id,label) VALUES (${id},${String(id).padStart(64, '0')})`
      );
    }
  });
}

test('SQLite worker sends one changed row and hashes a bounded result without returning rows', async () => {
  await using db = await openBatchFixture();
  await seedRows(db);
  const project = queryProjector(db.client);
  if (project === undefined) throw new Error('web projector unavailable');
  const statement = {
    sql: 'SELECT id,label FROM batch_rows ORDER BY id',
    values: [],
  };
  const watch = (base: string | null, version: string) =>
    project.read({
      ...statement,
      projection: { kind: 'watch', base, version },
    });
  const initial = project.version();
  const all = await watch(null, initial);
  expect(Array.isArray(all) && all.length).toBe(2000);
  await db.client.run(sql`UPDATE batch_rows SET label='changed' WHERE id=1000`);
  const patch = await watch(initial, 'b');
  expect(patch).toEqual({
    base: initial,
    length: 2000,
    changes: [[999, { id: 1000, label: 'changed' }]],
  });
  expect(JSON.stringify(patch).length * 1000).toBeLessThan(
    JSON.stringify(all).length
  );
  expect(await watch('b', 'c')).toEqual({
    base: 'b',
    length: 2000,
    changes: [],
  });
  await project.read({
    sql: 'SELECT 1',
    values: [],
    projection: { kind: 'forget', base: 'c' },
  });
  expect(Array.isArray(await watch('c', 'd'))).toBe(true);
  const hash = await project.read({
    sql: 'SELECT 1',
    values: [],
    projection: { kind: 'hash', tables: [['batch_rows', statement]], limit: 1 },
  });
  expect(hash).toEqual(
    new Bun.CryptoHasher('sha256')
      .update(
        [
          'hqtv2',
          'batch_rows',
          '1',
          JSON.stringify({ id: '1', label: '1'.padStart(64, '0') }),
        ].join('\0')
      )
      .digest('hex')
  );
});

test('watch versions are isolated across reorders, deletes and independent readers', async () => {
  await using db = await openBatchFixture();
  await db.client.run(insertRow(1));
  await db.client.run(insertRow(2));
  const project = queryProjector(db.client);
  if (project === undefined) throw new Error('web projector unavailable');
  const watch = (base: string | null, version: string) =>
    project.read({
      sql: 'SELECT id FROM batch_rows ORDER BY label',
      values: [],
      projection: { kind: 'watch', base, version },
    });
  expect(await watch(null, 'one')).toEqual([{ id: 1 }, { id: 2 }]);
  expect(await watch(null, 'two')).toEqual([{ id: 1 }, { id: 2 }]);
  await db.client.run(sql`UPDATE batch_rows SET label='a' WHERE id=2`);
  expect(await watch('one', 'three')).toEqual({
    base: 'one',
    length: 2,
    changes: [
      [0, 1],
      [1, 0],
    ],
  });
  await db.client.run(sql`DELETE FROM batch_rows WHERE id=1`);
  expect(await watch('two', 'four')).toEqual({
    base: 'two',
    length: 1,
    changes: [[0, 1]],
  });
  expect(await watch('three', 'five')).toEqual({
    base: 'three',
    length: 1,
    changes: [],
  });
  expect(await watch('three', 'six')).toEqual([{ id: 2 }]);
});

test('legacy SQLite workers return ordinary watch rows and a harmless hash probe', async () => {
  await using db = await openBatchFixture(true);
  const project = queryProjector(db.client);
  if (project === undefined) throw new Error('web projector unavailable');
  const statement = { sql: 'SELECT id FROM batch_rows', values: [] };
  const watch = (base: string | null, version: string) =>
    project.read({
      ...statement,
      projection: { kind: 'watch', base, version },
    });
  expect(await watch(null, 'first')).toEqual([]);
  await db.client.run(insertRow(7));
  expect(await watch('first', 'second')).toEqual([{ id: 7 }]);
  expect(
    await project.read({
      sql: 'SELECT 1',
      values: [],
      projection: {
        kind: 'hash',
        tables: [['batch_rows', statement]],
        limit: 1,
      },
    })
  ).toEqual([{ '1': 1 }]);
});
