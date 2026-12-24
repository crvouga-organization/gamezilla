import { expect, test } from 'bun:test';
import { BUNDLED_OWNER_ID } from '@product/game-puzzle-shared/bundled-content';
import {
  PLATFORM_PACK_LIMIT,
  puzzleContentPlatformPacks,
} from '@product/game-puzzle-shared/content-queries';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import { uniqueTables } from '@product/permissions-shared/world';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { bulk } from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { applyHardLimit } from '@platform/sync-engine-shared/apply-hard-limit';
import { rowsOf } from './query-rows';

const GAME_ID = 'pile';
const STAMP = '2024-06-01T00:00:00.000Z';
const TABLES = registerTables(uniqueTables(CONTENT_TABLES));
const ENV = {
  actorId: 'alice',
  deviceId: 'alice-phone',
  accountId: null,
  isAnon: true,
  now: () => new Date(0),
};

async function seedPublications(db: SqlClient): Promise<void> {
  const datedIds = Array.from(
    { length: PLATFORM_PACK_LIMIT },
    (_, index) => `dated-${String(index).padStart(4, '0')}`
  );
  const ids = ['missing-at-b', 'missing-at-a', ...datedIds];
  await db.run(sql`
    INSERT INTO puzzle_content_publications (
      id, owner_id, game_id, kind, published_revision_id, publication_count,
      status, published_at, created_at, updated_at, deleted_at
    )
    VALUES ${bulk(
      ids.map((id) => [
        id,
        BUNDLED_OWNER_ID,
        GAME_ID,
        'pack',
        `${id}-edition`,
        1,
        'published',
        id.startsWith('dated-') ? STAMP : null,
        STAMP,
        STAMP,
        null,
      ])
    )}
  `);
}

test('capped platform packs keep the same prefix on Postgres and SQLite when published_at is null', async () => {
  const sqlite = SqlClientImplBunSqlite.openMemory();
  const { sqlClient: postgres } = await createEmulatesPostgresTestClient(
    'platform_pack_published_at_order'
  );
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seedPublications(sqlite);
    await seedPublications(postgres);

    const params = { gameId: GAME_ID };
    const localRows = await puzzleContentPlatformPacks.run(
      { db: { query: rowsOf(sqlite) }, env: ENV },
      params
    );
    const localPrefix = applyHardLimit(localRows, PLATFORM_PACK_LIMIT * 2);
    const localIds = (localPrefix['puzzle_content_publications'] ?? []).map(
      (row) => String(row['id'])
    );
    expect(localIds).toHaveLength(PLATFORM_PACK_LIMIT);

    const result = await runQuery(
      {
        db: postgres,
        registry: {
          [puzzleContentPlatformPacks.name]: puzzleContentPlatformPacks,
        },
        auth: ENV,
        nextCheckpoint: () => '1',
      },
      { name: puzzleContentPlatformPacks.name, params }
    );
    if (!(result.status === 'ok' && 'tables' in result)) {
      throw new Error(
        `platform pack query returned ${result.status} without entity tables`
      );
    }
    const remoteIds = (result.tables['puzzle_content_publications'] ?? []).map(
      (row) => String(row['id'])
    );
    expect(remoteIds).toEqual(localIds);
    expect(remoteIds.slice(0, 3)).toEqual([
      'missing-at-a',
      'missing-at-b',
      'dated-0000',
    ]);
    expect(remoteIds).not.toContain('dated-0062');
    expect(remoteIds).not.toContain('dated-0063');
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
