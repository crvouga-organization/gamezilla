import { expect, test } from 'bun:test';
import { searchRating } from '@libs/game-matchmaking-shared-ts/synthetic-search-rating';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import {
  matchmakingOwners,
  matchmakingWaiting,
} from '@pkgs/matchmaking-sql-shared-ts/tables';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { multiplayerRatings } from '../src/multiplayer-tables';

async function waitingWorld() {
  const db = await openConformanceDb([
    ...PROFILE_TABLES,
    multiplayerRatings,
    matchmakingOwners,
    matchmakingWaiting,
  ]);
  await db.run(
    sql`INSERT INTO profile (id, account_kind) VALUES ('cedar', 'synthetic'), ('maple', 'synthetic'), ('bob', NULL)`
  );
  await db.run(sql`INSERT INTO chess_multiplayer_ratings (id, owner_id, speed, rating)
    VALUES ('cedar-rapid', 'cedar', 'rapid', 1675), ('bob-rapid', 'bob', 'rapid', 1325)`);
  const wait = async (owner: string, rating: number, joined: number) => {
    await db.run(
      sql`INSERT INTO matchmaking_owners (id, current_id, available) VALUES (${owner}, ${`w-${owner}`}, ${true})`
    );
    await db.run(sql`INSERT INTO matchmaking_waiting (id, owner_id, joined_at, data, partition_signature)
      VALUES (${`w-${owner}`}, ${owner}, ${joined}, ${JSON.stringify({ 'player/rating': rating })}, 'pool')`);
  };
  return { db, wait };
}

test('a Synthetic User searches at the level of the person waiting longest in its pool', async () => {
  const { db, wait } = await waitingWorld();
  await wait('maple', 1900, 1);
  await wait('bob', 1180, 2);
  expect(
    await searchRating(db, {
      ownerId: 'cedar',
      ratingPool: 'rapid',
      poolSignature: 'pool',
    })
  ).toBe(1180);
  expect(
    await searchRating(db, {
      ownerId: 'cedar',
      ratingPool: 'rapid',
      poolSignature: 'other',
    })
  ).toBe(1675);
});

test('a person always searches at their own rating', async () => {
  const { db, wait } = await waitingWorld();
  await wait('cedar', 1900, 1);
  expect(
    await searchRating(db, {
      ownerId: 'bob',
      ratingPool: 'rapid',
      poolSignature: 'pool',
    })
  ).toBe(1325);
});
