import { expect, test } from 'bun:test';
import { multiplayerRatings } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { searchRating } from '@libs/game-matchmaking-shared-ts/search-rating';
import { createEmulatesPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';

const SEARCHER = 'cedar';
const TABLES = registerTables([multiplayerRatings]);

async function seed(db: SqlClient): Promise<void> {
  await db.run(sql`INSERT INTO chess_multiplayer_ratings (id, owner_id, speed, rating)
    VALUES ('cedar-rapid', ${SEARCHER}, 'rapid', 1675),
      ('dated-blitz', 'dated', 'blitz', 1760),
      ('new-rapid', 'new', 'rapid', 1410)`);
}

async function verifyRatings(db: SqlClient): Promise<void> {
  const own = (ownerId: string) =>
    searchRating(db, {
      ownerId,
      ratingPool: 'rapid',
    });
  expect(await own(SEARCHER)).toBe(1675);
  expect(await own('dated')).toBe(1500);
  expect(await own('new')).toBe(1410);
  expect(await own('unrated')).toBe(1500);
}

async function checkOnBothEngines(check: (db: SqlClient) => Promise<void>) {
  const { sqlClient: postgres } = await createEmulatesPostgresTestClient(
    'search_joined_at_order'
  );
  const sqlite = SqlClientImplBunSqlite.openMemory();
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seed(sqlite);
    await seed(postgres);
    await check(sqlite);
    await check(postgres);
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
}

test('search uses the player’s rating for that clock or the starting rating', async () => {
  await checkOnBothEngines(verifyRatings);
});
