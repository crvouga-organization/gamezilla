import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';

test('bundled puzzle documents are read by owner and game instead of scanning a game', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    await db.connect();
    await reconcileSqliteSchema(db, registerTables(CONTENT_TABLES));
    await db.run(
      sql`CREATE INDEX autoidx_puzzle_content_documents_owner_game ON puzzle_content_documents (owner_id, game_id)`
    );
    for (let i = 0; i < 60; i++) {
      await db.run(sql`
        INSERT INTO puzzle_content_documents (
          id, owner_id, game_id, kind, status, publication_count, created_at, updated_at, deleted_at
        ) VALUES (
          ${`doc-${String(i)}`},
          ${i < 6 ? 'bundled' : `user-${String(i)}`},
          ${'game'},
          ${'pack'},
          ${'published'},
          ${1},
          ${'2026-01-01T00:00:00.000Z'},
          ${'2026-01-01T00:00:00.000Z'},
          ${null}
        )
      `);
    }
    const explainRows = await db.query(sql<{ detail: string }>`
      EXPLAIN QUERY PLAN
      SELECT docs.id, docs.game_id, docs.kind, docs.status, docs.published_revision_id, docs.publication_count, pubs.published_at
      FROM puzzle_content_documents AS docs
      LEFT JOIN puzzle_content_publications AS pubs ON pubs.id = docs.id
      WHERE docs.deleted_at IS NULL
        AND docs.owner_id = ${'bundled'}
        AND docs.game_id IN (${'game'})
    `);
    const detail = explainRows.map((row) => row.detail).join(' | ');
    expect(detail).toMatch(/SEARCH docs USING (COVERING )?INDEX .*owner_id/);
    expect(detail).not.toContain('SCAN docs');
  } finally {
    await db.disconnect();
  }
});
