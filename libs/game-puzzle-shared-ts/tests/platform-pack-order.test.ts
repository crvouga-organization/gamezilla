import { expect, test } from 'bun:test';
import { BUNDLED_OWNER_ID } from '@libs/game-puzzle-shared-ts/bundled-content';
import {
  PLATFORM_PACK_LIMIT,
  puzzleContentPlatformPacks,
} from '@libs/game-puzzle-shared-ts/content-queries';
import { CONTENT_TABLES } from '@libs/game-puzzle-shared-ts/content-tables';
import { uniqueTables } from '@libs/permissions-shared-ts/world';
import { createMockingbirdPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/mockingbird-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import { runQuery } from '@pkgs/sync-engine-server-ts/run-query';
import { applyHardLimit } from '@pkgs/sync-engine-shared-ts/apply-hard-limit';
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
  const { sqlClient: postgres } = await createMockingbirdPostgresTestClient(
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
    const localPrefix = applyHardLimit(
      localRows,
      puzzleContentPlatformPacks.limit
    );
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
