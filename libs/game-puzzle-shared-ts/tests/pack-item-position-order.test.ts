import { expect, test } from 'bun:test';
import { puzzleContentPackItems } from '@libs/game-puzzle-shared-ts/content-detail-queries';
import { CONTENT_TABLES } from '@libs/game-puzzle-shared-ts/content-tables';
import { uniqueTables } from '@libs/permissions-shared-ts/world';
import { createMockingbirdPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/mockingbird-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import { applyHardLimit } from '@pkgs/sync-engine-shared-ts/apply-hard-limit';
import { rowsOf } from './query-rows';

const REVISION = 'rev-1';
const CAP = 1000;
const TABLES = registerTables(uniqueTables(CONTENT_TABLES));
const ENV = {
  actorId: 'alice',
  deviceId: 'alice-phone',
  accountId: null,
  isAnon: true,
  now: () => new Date(0),
};

async function seed(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO puzzle_content_publications (id, published_revision_id)
    VALUES (${'doc-1'}, ${REVISION})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_revisions (id, document_id)
    VALUES (${REVISION}, ${'doc-1'})
  `);
  const numbered = Array.from({ length: CAP }, (_, index) => [
    `item-${String(index).padStart(4, '0')}`,
    REVISION,
    `puzzle-${String(index).padStart(4, '0')}`,
    index,
  ]);
  const rows = [...numbered, ['missing-pos', REVISION, 'puzzle-missing', null]];
  const batchSize = 1000;
  const batchCount = Math.ceil(rows.length / batchSize);
  for (let index = 0; index < batchCount; index += 1) {
    const start = index * batchSize;
    await db.run(sql`
      INSERT INTO puzzle_content_pack_items (
        id, pack_revision_id, puzzle_id, position
      ) VALUES ${bulk(rows.slice(start, start + batchSize).map((row) => [row[0], row[1], row[2], row[3]]))}
    `);
  }
}

async function itemIds(db: SqlClient): Promise<readonly string[]> {
  const limit = puzzleContentPackItems.limit;
  if (limit === undefined) throw new Error('pack item limit missing');
  const rows = await puzzleContentPackItems.run(
    { db: { query: rowsOf(db) }, env: ENV },
    { revisionId: REVISION }
  );
  const prefix = applyHardLimit(rows, limit);
  return (prefix['puzzle_content_pack_items'] ?? []).map((row) =>
    String(row['id'])
  );
}

test('capped pack items keep the same prefix on Postgres and SQLite when position is missing', async () => {
  const { sqlClient: postgres } = await createMockingbirdPostgresTestClient(
    'pack_item_position_order'
  );
  const sqlite = SqlClientImplBunSqlite.openMemory();
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seed(sqlite);
    await seed(postgres);
    const localIds = await itemIds(sqlite);
    const remoteIds = await itemIds(postgres);
    expect(localIds).toHaveLength(CAP);
    expect(remoteIds[0]).toBe('item-0000');
    expect(remoteIds).not.toContain('missing-pos');
    expect(remoteIds).toEqual(localIds);
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
