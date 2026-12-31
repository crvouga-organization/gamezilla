import { expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { multiplayerRatings } from '@product/game-matchmaking-shared/multiplayer-tables';
import { searchRating } from '@product/game-matchmaking-shared/rating-repository';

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
