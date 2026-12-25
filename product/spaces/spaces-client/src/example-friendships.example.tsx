import { canonicalUserPair } from '@libs/friends-shared-ts/canonical-pair';
import { pairId } from '@libs/friends-shared-ts/pair-id';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { AVERY, type ExamplePerson } from './example-people.example';

const HOUR_MS = 60 * 60 * 1000;

export function seedFriends(...friends: readonly ExamplePerson[]) {
  return async (db: SqlClient, now: number): Promise<void> => {
    const at = new Date(now - 30 * 24 * HOUR_MS).toISOString();
    for (const friend of friends) {
      const { userLow, userHigh } = canonicalUserPair(AVERY.id, friend.id);
      await db.run(sql`
        INSERT INTO friends_friendships (
          id, user_low, user_high, created_at, updated_at
        ) VALUES (
          ${pairId(userLow, userHigh)}, ${userLow}, ${userHigh}, ${at}, ${at}
        )
      `);
    }
  };
}

export function seedRequest(from: ExamplePerson, to: ExamplePerson) {
  return async (db: SqlClient, now: number): Promise<void> => {
    const at = new Date(now - 2 * HOUR_MS).toISOString();
    await db.run(sql`
      INSERT INTO friends_requests (
        id, from_user_id, to_user_id, status, created_at, updated_at
      ) VALUES (
        ${pairId(from.id, to.id)}, ${from.id}, ${to.id}, ${'pending'}, ${at}, ${at}
      )
    `);
  };
}
