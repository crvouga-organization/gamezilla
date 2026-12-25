import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';

test("a person's own move finds its place in their activity by index, not by reading all their history", async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    await db.connect();
    await reconcileSqliteSchema(db, registerTables(PUZZLE_TABLES));
    const nextActivity = await db.query(sql<{ detail: string }>`
      EXPLAIN QUERY PLAN
      SELECT MAX(activity_order) AS latest FROM chess_puzzle_interactions WHERE owner_id = ${'person'}
    `);
    const recordedMoves = await db.query(sql<{ detail: string }>`
      EXPLAIN QUERY PLAN
      SELECT kind, uci FROM chess_puzzle_interactions
      WHERE owner_id = ${'person'} AND puzzle_id = ${'puzzle'} AND deleted_at IS NULL
      ORDER BY activity_order ASC NULLS LAST, id ASC
    `);
    for (const steps of [nextActivity, recordedMoves]) {
      const detail = steps.map((row) => row.detail).join(' | ');
      expect(detail).toMatch(
        /SEARCH chess_puzzle_interactions USING (COVERING )?INDEX/
      );
      expect(detail).not.toContain('SCAN chess_puzzle_interactions');
    }
  } finally {
    await db.disconnect();
  }
});
