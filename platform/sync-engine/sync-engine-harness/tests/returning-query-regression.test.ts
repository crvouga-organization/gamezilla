import { expect, test } from 'bun:test';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { migrateLocalSchema } from '@platform/sync-engine-client/local-schema-migrate';
import { exampleLocalSchema } from '@platform/sync-engine-harness/local-schema';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';

test('a mutation keeps the rows returned by its atomic write', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await migrateLocalSchema(db, exampleLocalSchema);
    const wrapped = wrapMutationDb(db, {
      actorId: 'alice',
      deviceId: 'phone',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date('2026-10-02T00:00:00.000Z'),
      createId: () => 'note',
    });
    const rows = await wrapped.tx.query(sql<{ id: string; owner_id: string }>`
      INSERT INTO notes (id, owner_id, title, body)
      VALUES (${'note'}, ${'alice'}, ${''}, ${'accepted'})
      ON CONFLICT (id) DO UPDATE SET updated_at = notes.updated_at
      RETURNING id, owner_id`);
    expect(rows).toEqual([{ id: 'note', owner_id: 'alice' }]);
    expect(wrapped.getCapture().tables).toContain('notes');
  } finally {
    await db.disconnect();
  }
});
