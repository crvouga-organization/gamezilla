import { expect, spyOn, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { replayWithSavepoints } from '@platform/sync-engine-client/replay-savepoint';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import fc from 'fast-check';

test('replaying a batch keeps exactly the accepted effects and invokes each body once', async () => {
  await assertProperty(
    'queued writes preserve order and allocated ids across refusals',
    fc.asyncProperty(
      fc.array(fc.boolean(), { minLength: 1, maxLength: 20 }),
      async (accepted) => {
        const db = SqlClientImplEmulatesSqlite.open();
        try {
          await db.run(
            sql`CREATE TABLE events (id INTEGER PRIMARY KEY, previous_count INTEGER)`
          );
          let next = 0;
          const writes = accepted.map((keep) => async (tx: SqlTx) => {
            const id = next++;
            const [row] = await tx.query(
              sql<{ n: number }>`SELECT COUNT(*) AS n FROM events`
            );
            await tx.run(
              sql`INSERT INTO events (id, previous_count) VALUES (${id}, ${row?.n})`
            );
            if (!keep) throw new MutationError('REFUSED', 'refused');
          });
          await db.transaction((tx) => replayWithSavepoints(tx, writes));
          const ids = accepted.flatMap((keep, id) => (keep ? [id] : []));
          expect(
            await db.query(
              sql<{
                id: number;
                previous_count: number;
              }>`SELECT id, previous_count FROM events ORDER BY id`
            )
          ).toEqual(ids.map((id, previous_count) => ({ id, previous_count })));
          expect(next).toBe(accepted.length);
        } finally {
          await db.disconnect();
        }
      }
    )
  );
});

test('a late refusal preserves completed batches; a storage failure rolls back the whole merge', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  try {
    await db.run(sql`CREATE TABLE events (id INTEGER PRIMARY KEY)`);
    const writes = Array.from({ length: 140 }, (_, id) => async (tx: SqlTx) => {
      await tx.run(sql`INSERT INTO events (id) VALUES (${id})`);
      if (id === 135) throw new MutationError('REFUSED', 'refused');
    });
    await expect(
      db.transaction((tx) =>
        replayWithSavepoints(tx, [
          ...writes,
          async () => {
            throw new Error('storage failed');
          },
        ])
      )
    ).rejects.toThrow('storage failed');
    expect(
      await db.query(sql<{ n: number }>`SELECT COUNT(*) AS n FROM events`)
    ).toEqual([{ n: 0 }]);
    await db.transaction((tx) => replayWithSavepoints(tx, writes));
    expect(
      await db.query(sql<{ id: number }>`SELECT id FROM events ORDER BY id`)
    ).toEqual(writes.flatMap((_, id) => (id === 135 ? [] : [{ id }])));
  } finally {
    await db.disconnect();
  }
});

test('100 accepted single-statement replays share a savepoint', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  try {
    await db.run(sql`CREATE TABLE events (id INTEGER PRIMARY KEY)`);
    await db.transaction(async (tx) => {
      const statements = spyOn(tx, 'run');
      const writes = Array.from(
        { length: 100 },
        (_, id) => async (port: SqlTx) => {
          await port.run(sql`INSERT INTO events (id) VALUES (${id})`);
        }
      );
      await replayWithSavepoints(tx, writes);
      expect(statements.mock.calls.length).toBeLessThanOrEqual(
        writes.length + 2
      );
    });
    expect(
      await db.query(sql<{ n: number }>`SELECT COUNT(*) AS n FROM events`)
    ).toEqual([{ n: 100 }]);
  } finally {
    await db.disconnect();
  }
});
