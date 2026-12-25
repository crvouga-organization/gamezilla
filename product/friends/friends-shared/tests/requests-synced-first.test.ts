import { expect, test } from 'bun:test';
import {
  propagateRequestMeta,
  requestReadSharing,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { applyHardLimit } from '@platform/sync-engine-shared/apply-hard-limit';
import { friendRequests } from '@product/friends-shared/friend-requests-query';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { userBlocks } from '@product/friends-shared/user-blocks-query';
import { openConformanceDb } from '@product/permissions-shared/world';
import { queryCtxOver } from './query-context.fixture';

const SYNCED_ROWS = 40;
const LONG_AGO = '2025-01-01T00:00:00.000Z';
const NOW = '2026-12-22T00:00:00.000Z';
const ALICE = {
  actorId: 'alice',
  accountId: 'alice',
  deviceId: 'phone',
  isAnon: false,
  now: () => new Date(NOW),
};

async function longHistory() {
  const db = await openConformanceDb([...FRIENDS_TABLES]);
  await db.transaction(async (tx) => {
    for (let i = 0; i <= SYNCED_ROWS; i += 1) {
      const person = `person-${String(i)}`;
      await tx.run(sql`
        INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
        VALUES (${`a-${person}`}, ${person}, ${'alice'}, ${'declined'}, ${LONG_AGO}, ${LONG_AGO})`);
      await tx.run(sql`
        INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, updated_at, deleted_at)
        VALUES (${`a-${person}`}, ${'alice'}, ${person}, ${LONG_AGO}, ${LONG_AGO}, ${LONG_AGO})`);
    }
    await tx.run(sql`
      INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
      VALUES ('z-new', 'bob', 'alice', 'pending', ${NOW}, ${NOW})`);
    await tx.run(sql`
      INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, updated_at)
      VALUES ('z-new', 'alice', 'carol', ${NOW}, ${NOW})`);
  });
  return db;
}

// regression: friend-requests-stop-after-500
test.each([false, true])(
  'a new friend request and a block in force reach a person with more old ones than are synced (read together: %p)',
  async (together) => {
    const db = await longHistory();
    try {
      const scoped = withScopedRequestCache(db);
      if (together)
        requestReadSharing.setBatchQueryNames(
          scoped,
          new Set(['friendRequests', 'userBlocks'])
        );
      const base = queryCtxOver(scoped, ALICE);
      const ctx = { ...base, db: propagateRequestMeta(scoped, base.db) };
      for (const [query, table] of [
        [friendRequests, 'friends_requests'],
        [userBlocks, 'friends_blocks'],
      ] as const) {
        const synced = applyHardLimit(await query.run(ctx, {}), SYNCED_ROWS);
        expect(synced[table]).toHaveLength(SYNCED_ROWS);
        expect(synced[table]?.[0]?.['id']).toBe('z-new');
      }
    } finally {
      await db.disconnect();
    }
  }
);
