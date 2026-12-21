import { expect, test } from 'bun:test';
import { multiplayerRatings } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { searchRating } from '@libs/game-matchmaking-shared-ts/synthetic-search-rating';
import { createEmulatesPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';

const SEARCHER = 'cedar';
const DATED_RATING = 1500;
const profile = defineTable({
  domain: 'profile',
  name: 'profile',
  columns: { account_kind: 'text' },
});
const matchmakingOwners = defineTable({
  domain: 'matchmaking',
  name: 'matchmaking_owners',
  columns: { current_id: 'text', available: 'boolean' },
});
const matchmakingWaiting = defineTable({
  domain: 'matchmaking',
  name: 'matchmaking_waiting',
  columns: {
    owner_id: 'text',
    joined_at: 'integer',
    data: 'json',
    partition_signature: 'text',
  },
});
const TABLES = registerTables([
  profile,
  multiplayerRatings,
  matchmakingOwners,
  matchmakingWaiting,
]);

async function seed(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO profile (id, account_kind)
    VALUES (${SEARCHER}, ${'synthetic'}), (${'undated'}, ${null}), (${'dated'}, ${null})
  `);
  await db.run(sql`INSERT INTO chess_multiplayer_ratings (id, owner_id, speed, rating)
    VALUES ('cedar-rapid', ${SEARCHER}, 'rapid', 1675),
      ('dated-blitz', 'dated', 'blitz', 1760),
      ('new-rapid', 'new', 'rapid', 1410)`);
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${'undated'}, ${'w-undated'}, ${true}), (${'dated'}, ${'w-dated'}, ${true})
  `);
  await db.run(sql`
    INSERT INTO matchmaking_waiting (id, owner_id, joined_at, data, partition_signature)
    VALUES
      (${'w-undated'}, ${'undated'}, ${null}, ${JSON.stringify({ 'player/rating': 1000 })}, ${'pool'}),
      (${'w-dated'}, ${'dated'}, ${5}, ${JSON.stringify({ 'player/rating': DATED_RATING })}, ${'pool'})
  `);
}

function rating(db: SqlClient): Promise<number> {
  return new Promise<number>((resolve) => {
    resolve(
      searchRating(db, {
        ownerId: SEARCHER,
        ratingPool: 'rapid',
        poolSignature: 'pool',
      })
    );
  });
}

async function verifyRatings(db: SqlClient): Promise<void> {
  const own = (ownerId: string) =>
    searchRating(db, {
      ownerId,
      ratingPool: 'rapid',
      poolSignature: 'other',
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

test('a missing join time is not the longest wait on either engine', async () => {
  await checkOnBothEngines(async (db) => {
    expect(await rating(db)).toBe(DATED_RATING);
  });
});

test('an empty rapid queue uses only the searcher’s rapid rating or the starting 1500', async () => {
  await checkOnBothEngines(verifyRatings);
});
