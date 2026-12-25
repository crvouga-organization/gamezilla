import { expect, test } from 'bun:test';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { retirePlayerReports } from '@product/app-root-server/scheduled-outbox-round';

test('unreviewed reports expire independently of blocks and recent restrictions', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  const now = Date.parse('2026-10-11T00:00:00.000Z');
  await retirePlayerReports(db, now);
  await db.run(
    sql`CREATE TABLE friends_reports(id TEXT PRIMARY KEY, created_at TEXT,reviewed_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO friends_reports VALUES ('old','2026-10-03',NULL),('new','2026-10-10',NULL),('restricted','2026-10-01','2026-10-09')`
  );
  await retirePlayerReports(db, now);
  expect(
    await db.query(
      sql<{ id: string }>`SELECT id FROM friends_reports ORDER BY id`
    )
  ).toEqual([{ id: 'new' }, { id: 'restricted' }]);
  await retirePlayerReports(db, now + 7 * 86400000);
  expect(
    await db.query(sql<{ id: string }>`SELECT id FROM friends_reports`)
  ).toEqual([]);
});
