import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { friendships } from '@product/friends-shared/friendships-query';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { queryCtxOver } from './query-context.fixture';

test('friend profiles carry the same username uniqueness value as own profiles', async () => {
  const db = await openConformanceDb([...FRIENDS_TABLES, ...PROFILE_TABLES]);
  const stamp = '2026-10-01T00:00:00.000Z';
  try {
    await db.run(sql`
      INSERT INTO profile (id, username, username_norm, created_at)
      VALUES (${'bob'}, ${'bob_new'}, ${'bob_new'}, ${stamp})
    `);
    await db.run(sql`
      INSERT INTO friends_friendships (id, user_low, user_high, created_at)
      VALUES (${'alice-bob'}, ${'alice'}, ${'bob'}, ${stamp})
    `);
    const snapshot = await friendships.run(
      queryCtxOver(db, {
        actorId: 'alice',
        accountId: 'alice',
        deviceId: 'phone',
        isAnon: false,
        now: () => new Date(stamp),
      }),
      {}
    );
    expect(snapshot['profile']).toEqual([
      expect.objectContaining({
        id: 'bob',
        username: 'bob_new',
        username_norm: 'bob_new',
      }),
    ]);
  } finally {
    await db.disconnect();
  }
});
