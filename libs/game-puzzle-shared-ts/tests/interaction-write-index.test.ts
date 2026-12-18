import { expect, test } from 'bun:test';
import { PUZZLE_TABLES } from '@libs/game-puzzle-shared-ts/puzzle-tables';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';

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
