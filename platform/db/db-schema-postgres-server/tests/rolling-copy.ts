import { expect } from 'bun:test';
import { postgres } from '@platform/db-schema-postgres-shared/driver';
import { BACKFILL_BATCH_ROWS } from '@platform/db-schema-postgres-shared/lock-budget';
import { advanceOnlineCopies } from '@platform/db-schema-postgres-shared/online-backfill';
import { atSchemaRelease } from '@platform/db-schema-postgres-shared/schema-release';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { PostgresSqlClient } from '@platform/sql-client-shared/interface';
import sql, { bulk } from '@platform/sql-shared/sql';

const original = defineTable({
  domain: 'notes',
  name: 'notes',
  columns: { body: 'text' },
});
const expanded = defineTable({
  domain: 'notes',
  name: 'notes',
  columns: {
    body: 'text',
    extra: 'text',
    caption: { type: 'text', onlineFrom: 'body' },
  },
});
const old = atSchemaRelease(registerTables([original]), 1);
const next = atSchemaRelease(registerTables([expanded]), 2);

export async function verifyRollingCopy(db: PostgresSqlClient) {
  const batch = () => advanceOnlineCopies(db, db.dbScope, next);
  await postgres(old, db).reconcile();
  const inputs = Array.from({ length: BACKFILL_BATCH_ROWS + 1 }, (_, i) => [
    String(i),
    'old',
  ]);
  await db.run(sql`INSERT INTO notes (id,body) VALUES ${bulk(inputs)}`);
  await postgres(next, db).reconcile();
  await db.run(
    sql`INSERT INTO notes(id,body,caption) VALUES ('both','dual','dual'), ('partial','reader',NULL), ('empty',NULL,NULL)`
  );
  expect(await batch()).toBe(BACKFILL_BATCH_ROWS);
  await postgres(old, db).reconcile();
  expect(
    await db.query(
      sql<{ body: string }>`SELECT body FROM notes WHERE id='both'`
    )
  ).toEqual([{ body: 'dual' }]);
  await db.run(sql`INSERT INTO notes (id,body) VALUES ('-late','late')`);
  await db.run(sql`UPDATE notes SET body='legacy edit' WHERE id='partial'`);
  await postgres(next, db).reconcile();
  await db.run(sql`UPDATE notes SET caption='newer edit' WHERE id='partial'`);
  expect(await batch()).toBe(2);
  expect(await batch()).toBe(0);
  expect(
    await db.query(
      sql<{
        caption: string | null;
      }>`SELECT caption FROM notes WHERE id IN ('both','-late','partial','empty') ORDER BY id`
    )
  ).toEqual([
    { caption: 'late' },
    { caption: 'dual' },
    { caption: null },
    { caption: 'newer edit' },
  ]);
  await expect(
    postgres(atSchemaRelease(registerTables([original]), 2), db).reconcile()
  ).rejects.toThrow('not declared');
  await db.run(sql`COMMENT ON COLUMN notes.caption IS NULL`);
  await expect(postgres(old, db).reconcile()).rejects.toThrow('not declared');
  await expect(advanceOnlineCopies(db, db.dbScope, next)).rejects.toThrow(
    'No matching expansion'
  );
}

export async function verifyFreshCopy(db: PostgresSqlClient) {
  await postgres(next, db).reconcile();
  await postgres(old, db).reconcile();
  await db.run(
    sql`INSERT INTO notes (id,body) VALUES ('fresh','from old writer')`
  );
  await postgres(next, db).reconcile();
  expect(await advanceOnlineCopies(db, db.dbScope, next)).toBe(1);
  expect(
    await db.query(
      sql<{ caption: string }>`SELECT caption FROM notes WHERE id='fresh'`
    )
  ).toEqual([{ caption: 'from old writer' }]);
}
