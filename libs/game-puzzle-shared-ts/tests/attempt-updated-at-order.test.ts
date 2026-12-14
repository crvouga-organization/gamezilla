import { expect, test } from 'bun:test';
import { puzzleContentAttemptsOwned } from '@libs/game-puzzle-shared-ts/attempt-query';
import { ATTEMPT_TABLES } from '@libs/game-puzzle-shared-ts/attempt-tables';
import { CONTENT_PAGE_SIZE } from '@libs/game-puzzle-shared-ts/content-query-scope';
import { uniqueTables } from '@libs/permissions-shared-ts/world';
import { createMockingbirdPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/mockingbird-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import { rowsOf } from './query-rows';

const ACTOR = 'alice';
const GAME = 'pile';
const UPDATED_AT = '2024-06-01T00:00:00.000Z';
const TABLES = registerTables(uniqueTables(ATTEMPT_TABLES));
const ENV = {
  actorId: ACTOR,
  deviceId: 'alice-phone',
  accountId: null,
  isAnon: true,
  now: () => new Date(0),
};

async function seed(db: SqlClient): Promise<void> {
  const dated = Array.from({ length: CONTENT_PAGE_SIZE }, (_, index) => [
    `dated-${String(index).padStart(2, '0')}`,
    ACTOR,
    GAME,
    1,
    UPDATED_AT,
  ]);
  const rows = [...dated, ['missing-at', ACTOR, GAME, 1, null]];
  await db.run(sql`
    INSERT INTO puzzle_content_attempts (
      id, owner_id, game_id, activity_order, updated_at
    ) VALUES ${bulk(rows.map((row) => [row[0], row[1], row[2], row[3], row[4]]))}
  `);
}

async function attemptIds(db: SqlClient): Promise<readonly string[]> {
  const rows = await puzzleContentAttemptsOwned.run(
    { db: { query: rowsOf(db) }, env: ENV },
    {
      gameId: GAME,
      beforeOrder: Number.MAX_SAFE_INTEGER,
      beforeAt: '9999-12-31T23:59:59.999Z',
      beforeId: '',
      unfinishedOnly: false,
    }
  );
  return (rows['puzzle_content_attempts'] ?? []).map((row) =>
    String(row['id'])
  );
}

test('a capped attempt page keeps the same prefix on Postgres and SQLite when updated_at is missing', async () => {
  const { sqlClient: postgres } = await createMockingbirdPostgresTestClient(
    'attempt_updated_at_order'
  );
  const sqlite = SqlClientImplBunSqlite.openMemory();
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seed(sqlite);
    await seed(postgres);
    const localIds = await attemptIds(sqlite);
    const remoteIds = await attemptIds(postgres);
    expect(localIds).toHaveLength(CONTENT_PAGE_SIZE);
    expect(remoteIds[0]).toBe('dated-31');
    expect(remoteIds).not.toContain('missing-at');
    expect(remoteIds).toEqual(localIds);
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
