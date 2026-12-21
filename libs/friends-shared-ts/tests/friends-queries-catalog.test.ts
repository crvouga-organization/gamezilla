import { expect, test } from 'bun:test';
import { friendRequests } from '@libs/friends-shared-ts/friend-requests-query';
import { FRIENDS_QUERIES } from '@libs/friends-shared-ts/queries';
import { FRIENDS_TABLES } from '@libs/friends-shared-ts/tables';
import { userBlocks } from '@libs/friends-shared-ts/user-blocks-query';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import {
  propagateRequestMeta,
  requestReadSharing,
  withScopedRequestCache,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { queryCtxOver } from './query-context.fixture';

const STAMP = '2026-10-01T00:00:00.000Z';

test('FRIENDS_QUERIES registers searchPeople and runs friendRequests and userBlocks standalone and bundled', async () => {
  const names = FRIENDS_QUERIES.map((query) => query.name);
  expect(names).toContain('searchPeople');
  expect(names).toContain('searchProfiles');

  const db = await openConformanceDb([...FRIENDS_TABLES]);
  try {
    await db.run(sql`
      INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
      VALUES ('req-1', 'alice', 'bob', 'pending', ${STAMP}, ${STAMP})
    `);
    await db.run(sql`
      INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, updated_at)
      VALUES ('blk-1', 'alice', 'carol', ${STAMP}, ${STAMP})
    `);
    const identity = {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'dev-1',
      isAnon: false,
      now: () => new Date(STAMP),
    };

    const standaloneReqs = await friendRequests.run(
      queryCtxOver(db, identity),
      {}
    );
    const standaloneBlocks = await userBlocks.run(
      queryCtxOver(db, identity),
      {}
    );
    expect(standaloneReqs['friends_requests']).toHaveLength(1);
    expect(standaloneBlocks['friends_blocks']).toHaveLength(1);

    const bundledDb = withScopedRequestCache(db);
    requestReadSharing.setBatchQueryNames(
      bundledDb,
      new Set(['friendRequests', 'userBlocks'])
    );
    const baseCtx = queryCtxOver(bundledDb, identity);
    const bundledCtx = {
      ...baseCtx,
      db: propagateRequestMeta(bundledDb, baseCtx.db),
    };
    const bundledReqs = await friendRequests.run(bundledCtx, {});
    const bundledBlocks = await userBlocks.run(bundledCtx, {});
    expect(bundledReqs['friends_requests']).toHaveLength(1);
    expect(bundledBlocks['friends_blocks']).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});
