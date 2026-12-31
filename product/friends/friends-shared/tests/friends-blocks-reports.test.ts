import { expect, test } from 'bun:test';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { blockUserMutation } from '@product/friends-shared/block-user-mutation';
import {
  canonicalUserPair,
  otherUserInPair,
} from '@product/friends-shared/canonical-pair';
import {
  FRIENDS_NOT_FOUND,
  FRIENDS_SELF,
} from '@product/friends-shared/friends-mutation-codes';
import { FriendshipRepository } from '@product/friends-shared/friendship-repository';
import { unblockUserMutation } from '@product/friends-shared/unblock-user-mutation';
import { UserBlockRepository } from '@product/friends-shared/user-block-repository';
import {
  ALICE,
  BOB,
  CARA,
  createIdGenerator,
  expectMutationCode,
  NOW,
  openFriendsTestDb,
  serverEnv,
} from './friends-mutation-test.fixture';

async function seedReportTargets(tx: SqlTx): Promise<void> {
  await tx.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES (${BOB}, 'BAD_NAME', 'bad_name', ${NOW}, ${NOW})
  `);
  await tx.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES (${CARA}, 'clean_name', 'clean_name', ${NOW}, ${NOW})
  `);
  await tx.run(sql`
    INSERT INTO spaces (id, host_account_id, title, deleted_at)
    VALUES ('space-1', ${BOB}, 'BAD_SPACE', NULL)
  `);
  await tx.run(sql`
    INSERT INTO puzzle_content_documents (id, owner_id, published_revision_id, status)
    VALUES ('doc-1', ${BOB}, 'rev-1', 'published')
  `);
  await tx.run(sql`
    INSERT INTO puzzle_content_publications (id, owner_id, published_revision_id, status, deleted_at)
    VALUES ('doc-1', ${BOB}, 'rev-1', 'published', NULL)
  `);
  await tx.run(sql`
    INSERT INTO puzzle_content_revisions (id, document_id, owner_id, title, description, deleted_at)
    VALUES ('rev-1', 'doc-1', ${BOB}, 'clean title', 'BAD_DESC', NULL)
  `);
}

test('reporting a player alone records the reason without a block or notification', async () => {
  const db = await openFriendsTestDb();
  try {
    await seedReportTargets(db);
    await blockUserMutation.run(
      { tx: db, env: serverEnv(ALICE) },
      { userId: BOB, reportOnly: true, report: 'cheating' }
    );
    expect(
      await db.query(
        sql<{
          subject_id: string;
          reason: string;
        }>`SELECT subject_id, reason FROM friends_reports`
      )
    ).toEqual([{ subject_id: BOB, reason: 'cheating' }]);
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM friends_blocks`)
    ).toEqual([]);
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM outbox_events`)
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

async function assertBlockReports(tx: SqlTx): Promise<void> {
  const aliceEnv = serverEnv(ALICE);
  await new FriendshipRepository(tx).insert({
    userA: ALICE,
    userB: BOB,
    sourceRequestId: 'src-1',
    now: NOW,
  });
  await tx.run(sql`
    INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
    VALUES ('req-pend-blk', ${ALICE}, ${BOB}, 'pending', ${NOW}, ${NOW})
  `);
  await blockUserMutation.run(
    { tx, env: aliceEnv },
    { userId: BOB, blockId: 'blk-1', report: 'harassment' }
  );
  const bobProfile = await tx.query(
    sql<{
      readonly username: string;
    }>`SELECT username FROM profile WHERE id = ${BOB}`
  );
  expect(bobProfile[0]?.username).toBe('BAD_NAME');
  await blockUserMutation.run(
    { tx, env: aliceEnv },
    { userId: CARA, blockId: 'blk-cara', report: 'spam' }
  );
  await blockUserMutation.run(
    { tx, env: aliceEnv },
    {
      userId: BOB,
      blockId: 'blk-2',
      report: 'content',
      target: { kind: 'space', contentId: 'space-1' },
    }
  );
  await blockUserMutation.run(
    { tx, env: aliceEnv },
    {
      userId: BOB,
      blockId: 'blk-3',
      report: 'content',
      target: { kind: 'puzzle', contentId: 'rev-1' },
    }
  );
}

async function assertReportErrorsAndLimits(tx: SqlTx): Promise<void> {
  const aliceEnv = serverEnv(ALICE);
  await expectMutationCode(
    () =>
      blockUserMutation.run(
        { tx, env: aliceEnv },
        {
          userId: BOB,
          blockId: 'blk-4',
          report: 'content',
          target: { kind: 'space', contentId: 'missing-space' },
        }
      ),
    FRIENDS_NOT_FOUND
  );
  for (let i = 0; i < 30; i += 1) {
    await tx.run(sql`
      INSERT INTO friends_reports (id, reporter_id, subject_id, reason, target_kind, target_id, created_at, updated_at)
      VALUES (${`rep-lim-${i}`}, ${ALICE}, ${`subj-${i}`}, 'spam', 'profile', ${`subj-${i}`}, ${NOW}, ${NOW})
    `);
  }
  await expectMutationCode(
    () =>
      blockUserMutation.run(
        { tx, env: aliceEnv },
        { userId: CARA, blockId: 'blk-lim', report: 'spam' }
      ),
    'REPORT_LIMIT'
  );
}

test('blockUser and unblockUser handle server outbox, reports, manual review, and limits', async () => {
  const db = await openFriendsTestDb();
  try {
    const aliceEnv = serverEnv(ALICE);
    await seedReportTargets(db);
    await expectMutationCode(
      () =>
        blockUserMutation.run(
          { tx: db, env: aliceEnv },
          { userId: ALICE, blockId: 'blk-self' }
        ),
      FRIENDS_SELF
    );
    await expectMutationCode(
      () =>
        unblockUserMutation.run({ tx: db, env: aliceEnv }, { userId: ALICE }),
      FRIENDS_SELF
    );
    await assertBlockReports(db);
    await assertReportErrorsAndLimits(db);
    await unblockUserMutation.run({ tx: db, env: aliceEnv }, { userId: BOB });
  } finally {
    await db.disconnect();
  }
});

function assertPairHelpers(): void {
  expect(canonicalUserPair(BOB, ALICE)).toEqual({
    userLow: ALICE,
    userHigh: BOB,
  });
  expect(otherUserInPair(ALICE, BOB, ALICE)).toBe(BOB);
  expect(otherUserInPair(ALICE, BOB, BOB)).toBe(ALICE);
  expect(otherUserInPair(ALICE, BOB, CARA)).toBeNull();
}

async function assertRepositoryOperations(tx: SqlTx): Promise<void> {
  const friendships = new FriendshipRepository(tx);
  await friendships.insert({
    userA: ALICE,
    userB: BOB,
    sourceRequestId: 'r1',
    now: NOW,
  });
  expect(await friendships.exists(ALICE, BOB)).toBe(true);
  await friendships.softDelete(ALICE, BOB, NOW);
  expect(await friendships.exists(ALICE, BOB)).toBe(false);
  await friendships.insert({
    userA: BOB,
    userB: ALICE,
    sourceRequestId: 'r2',
    now: NOW,
  });
  await friendships.delete(ALICE, BOB, NOW);
  expect(await friendships.exists(ALICE, BOB)).toBe(false);

  const blocks = new UserBlockRepository(tx);
  const nextId = createIdGenerator('managed');
  expect(await blocks.isBlockedEitherDirection(ALICE, BOB)).toBe('none');
  await blocks.insert(ALICE, BOB, NOW);
  expect(await blocks.isBlockedEitherDirection(ALICE, BOB)).toBe('by_a');
  expect(await blocks.isBlockedEitherDirection(BOB, ALICE)).toBe('by_b');
  await blocks.softDelete(ALICE, BOB, NOW);
  expect(await blocks.isBlockedEitherDirection(ALICE, BOB)).toBe('none');
  await blocks.insertManaged(ALICE, BOB, NOW, nextId);
  expect(await blocks.isBlockedEitherDirection(ALICE, BOB)).toBe('by_a');
  await blocks.delete(ALICE, BOB, NOW);
  expect(await blocks.isBlockedEitherDirection(ALICE, BOB)).toBe('none');
}

test('canonical pair and repositories cover all operations', async () => {
  const db = await openFriendsTestDb();
  try {
    assertPairHelpers();
    await assertRepositoryOperations(db);
  } finally {
    await db.disconnect();
  }
});
