import { expect, test } from 'bun:test';
import { acceptFriendRequestMutation } from '@libs/friends-shared-ts/accept-friend-request-mutation';
import { blockUserMutation } from '@libs/friends-shared-ts/block-user-mutation';
import { cancelFriendRequestMutation } from '@libs/friends-shared-ts/cancel-friend-request-mutation';
import { declineFriendRequestMutation } from '@libs/friends-shared-ts/decline-friend-request-mutation';
import {
  FRIENDS_ALREADY_FRIENDS,
  FRIENDS_BLOCKED,
  FRIENDS_COOLDOWN,
  FRIENDS_FORBIDDEN,
  FRIENDS_NOT_FOUND,
  FRIENDS_REQUEST_EXISTS,
  FRIENDS_REQUESTS_DISABLED,
  FRIENDS_SELF,
} from '@libs/friends-shared-ts/friends-mutation-codes';
import {
  BlockChanged,
  FriendRequestAccepted,
  FriendRequestClosed,
  FriendRequestSent,
} from '@libs/friends-shared-ts/friends-outbox-messages';
import { removeFriendMutation } from '@libs/friends-shared-ts/remove-friend-mutation';
import { sendFriendRequestMutation } from '@libs/friends-shared-ts/send-friend-request-mutation';
import { unblockUserMutation } from '@libs/friends-shared-ts/unblock-user-mutation';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  ALICE,
  BOB,
  CARA,
  expectMutationCode,
  NOW,
  openFriendsTestDb,
  serverEnv,
} from './friends-mutation-test.fixture';

async function assertAcceptEdgeCases(tx: SqlTx): Promise<void> {
  const aliceEnv = serverEnv(ALICE);
  const bobEnv = serverEnv(BOB);
  await expectMutationCode(
    () =>
      acceptFriendRequestMutation.run(
        { tx, env: bobEnv },
        { requestId: 'missing' }
      ),
    FRIENDS_NOT_FOUND
  );
  await tx.run(sql`
    INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
    VALUES ('req-del', ${ALICE}, ${BOB}, 'account_deleted', ${NOW}, ${NOW})
  `);
  await expectMutationCode(
    () =>
      acceptFriendRequestMutation.run(
        { tx, env: bobEnv },
        { requestId: 'req-del' }
      ),
    'account_deleted'
  );
  await tx.run(sql`
    INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
    VALUES ('req-cancelled', ${ALICE}, ${BOB}, 'cancelled', ${NOW}, ${NOW})
  `);
  await expectMutationCode(
    () =>
      acceptFriendRequestMutation.run(
        { tx, env: aliceEnv },
        { requestId: 'req-cancelled' }
      ),
    FRIENDS_FORBIDDEN
  );
  await expectMutationCode(
    () =>
      acceptFriendRequestMutation.run(
        { tx, env: bobEnv },
        { requestId: 'req-cancelled' }
      ),
    FRIENDS_FORBIDDEN
  );
}

async function assertCancelFlow(tx: SqlTx): Promise<void> {
  const aliceEnv = serverEnv(ALICE);
  const bobEnv = serverEnv(BOB);
  await expectMutationCode(
    () =>
      cancelFriendRequestMutation.run(
        { tx, env: aliceEnv },
        { requestId: 'none' }
      ),
    FRIENDS_NOT_FOUND
  );
  await sendFriendRequestMutation.run(
    { tx, env: aliceEnv },
    { requestId: 'req-c1', toUserId: CARA }
  );
  await expectMutationCode(
    () =>
      cancelFriendRequestMutation.run(
        { tx, env: bobEnv },
        { requestId: 'req-c1' }
      ),
    FRIENDS_FORBIDDEN
  );
  await cancelFriendRequestMutation.run(
    { tx, env: aliceEnv },
    { requestId: 'req-c1' }
  );
  await cancelFriendRequestMutation.run(
    { tx, env: aliceEnv },
    { requestId: 'req-c1' }
  );
}

async function assertDeclineFlow(tx: SqlTx): Promise<void> {
  const aliceEnv = serverEnv(ALICE);
  const bobEnv = serverEnv(BOB);
  const caraEnv = serverEnv(CARA);
  await expectMutationCode(
    () =>
      declineFriendRequestMutation.run(
        { tx, env: bobEnv },
        { requestId: 'none' }
      ),
    FRIENDS_NOT_FOUND
  );
  await sendFriendRequestMutation.run(
    { tx, env: aliceEnv },
    { requestId: 'req-d1', toUserId: CARA }
  );
  await expectMutationCode(
    () =>
      declineFriendRequestMutation.run(
        { tx, env: aliceEnv },
        { requestId: 'req-d1' }
      ),
    FRIENDS_FORBIDDEN
  );
  await declineFriendRequestMutation.run(
    { tx, env: caraEnv },
    { requestId: 'req-d1' }
  );
  await declineFriendRequestMutation.run(
    { tx, env: caraEnv },
    { requestId: 'req-d1' }
  );
}

async function assertCancelAndDecline(tx: SqlTx): Promise<void> {
  await assertCancelFlow(tx);
  await assertDeclineFlow(tx);
}

function assertOutboxGuards(): void {
  expect(
    FriendRequestSent.is({
      type: FriendRequestSent.type,
      payload: { requestId: 'r', fromUserId: ALICE, toUserId: BOB },
    })
  ).toBe(true);
  expect(
    FriendRequestAccepted.is({
      type: FriendRequestAccepted.type,
      payload: { requestId: 'r', fromUserId: ALICE, toUserId: BOB },
    })
  ).toBe(true);
  expect(
    FriendRequestClosed.is({
      type: FriendRequestClosed.type,
      payload: { requestId: 'r', toUserId: BOB },
    })
  ).toBe(true);
  expect(
    BlockChanged.is({
      type: BlockChanged.type,
      payload: { blockerId: ALICE, blockedId: BOB },
    })
  ).toBe(true);
}

async function assertSendAcceptRemove(tx: SqlTx): Promise<void> {
  const aliceEnv = serverEnv(ALICE);
  const bobEnv = serverEnv(BOB);
  await expectMutationCode(
    () =>
      sendFriendRequestMutation.run(
        { tx, env: aliceEnv },
        { requestId: 'req-self', toUserId: ALICE }
      ),
    FRIENDS_SELF
  );
  await sendFriendRequestMutation.run(
    { tx, env: aliceEnv },
    { requestId: 'req-1', toUserId: BOB }
  );
  await sendFriendRequestMutation.run(
    { tx, env: aliceEnv },
    { requestId: 'req-dup', toUserId: BOB }
  );
  await expectMutationCode(
    () =>
      sendFriendRequestMutation.run(
        { tx, env: bobEnv },
        { requestId: 'req-rev', toUserId: ALICE }
      ),
    FRIENDS_REQUEST_EXISTS
  );
  await acceptFriendRequestMutation.run(
    { tx, env: bobEnv },
    { requestId: 'req-1' }
  );
  await acceptFriendRequestMutation.run(
    { tx, env: bobEnv },
    { requestId: 'req-1' }
  );
  await expectMutationCode(
    () =>
      sendFriendRequestMutation.run(
        { tx, env: aliceEnv },
        { requestId: 'req-af', toUserId: BOB }
      ),
    FRIENDS_ALREADY_FRIENDS
  );
  await expectMutationCode(
    () => removeFriendMutation.run({ tx, env: aliceEnv }, { userId: ALICE }),
    FRIENDS_SELF
  );
  await removeFriendMutation.run({ tx, env: aliceEnv }, { userId: BOB });
  await expectMutationCode(
    () => removeFriendMutation.run({ tx, env: aliceEnv }, { userId: BOB }),
    FRIENDS_NOT_FOUND
  );
}

test('server-side request lifecycle emits outbox events and enforces validation rules', async () => {
  const db = await openFriendsTestDb();
  try {
    await assertSendAcceptRemove(db);
    await assertAcceptEdgeCases(db);
    await assertCancelAndDecline(db);
    const outbox = await db.query(
      sql<{ readonly id: string }>`SELECT id FROM outbox_events`
    );
    expect(outbox.length).toBeGreaterThanOrEqual(4);
    assertOutboxGuards();
  } finally {
    await db.disconnect();
  }
});

async function assertPrivacyAndBlockChecks(tx: SqlTx): Promise<void> {
  const aliceEnv = serverEnv(ALICE);
  const bobEnv = serverEnv(BOB);
  await tx.run(sql`
    INSERT INTO profile_privacy_settings (id, owner_id, friend_requests_policy, created_at, updated_at)
    VALUES ('priv-cara', ${CARA}, 'nobody', ${NOW}, ${NOW})
  `);
  await expectMutationCode(
    () =>
      sendFriendRequestMutation.run(
        { tx, env: aliceEnv },
        { requestId: 'req-priv', toUserId: CARA }
      ),
    FRIENDS_REQUESTS_DISABLED
  );
  await tx.run(sql`
    INSERT INTO friends_requests (id, from_user_id, to_user_id, status, responded_at, created_at, updated_at)
    VALUES ('req-decl-recent', ${ALICE}, ${BOB}, 'declined', ${NOW}, ${NOW}, ${NOW})
  `);
  await expectMutationCode(
    () =>
      sendFriendRequestMutation.run(
        { tx, env: aliceEnv },
        { requestId: 'req-cool', toUserId: BOB }
      ),
    FRIENDS_COOLDOWN
  );
  await tx.run(sql`
    UPDATE friends_requests SET responded_at = 'not-a-date' WHERE id = 'req-decl-recent'
  `);
  await sendFriendRequestMutation.run(
    { tx, env: aliceEnv },
    { requestId: 'req-ok-after-bad-date', toUserId: BOB }
  );
  await blockUserMutation.run(
    { tx, env: bobEnv },
    { userId: ALICE, blockId: 'blk-ba' }
  );
  await expectMutationCode(
    () =>
      sendFriendRequestMutation.run(
        { tx, env: aliceEnv },
        { requestId: 'req-blocked', toUserId: BOB }
      ),
    FRIENDS_BLOCKED
  );
}

async function assertServerRequestLimits(tx: SqlTx): Promise<void> {
  const aliceEnv = serverEnv(ALICE);
  const bobEnv = serverEnv(BOB);
  await tx.run(sql`
    INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
    VALUES ('req-accept-blk', ${ALICE}, ${BOB}, 'pending', ${NOW}, ${NOW})
  `);
  await expectMutationCode(
    () =>
      acceptFriendRequestMutation.run(
        { tx, env: bobEnv },
        { requestId: 'req-accept-blk' }
      ),
    FRIENDS_BLOCKED
  );
  await unblockUserMutation.run({ tx, env: bobEnv }, { userId: ALICE });
  await tx.run(sql`DELETE FROM friends_requests`);
  await tx.run(sql`
    INSERT INTO friends_reports (id, reporter_id, subject_id, reason, target_kind, target_id, decision, reviewed_at, created_at, updated_at)
    VALUES ('rep-r1', ${BOB}, ${ALICE}, 'spam', 'profile', ${ALICE}, 'restrict', ${NOW}, ${NOW}, ${NOW})
  `);
  await expectMutationCode(
    () =>
      sendFriendRequestMutation.run(
        { tx, env: aliceEnv },
        { requestId: 'req-restricted', toUserId: BOB }
      ),
    FRIENDS_REQUESTS_DISABLED
  );
  await tx.run(sql`DELETE FROM friends_reports`);
  for (let i = 0; i < 20; i += 1) {
    await tx.run(sql`
      INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
      VALUES (${`req-lim-${i}`}, ${ALICE}, ${`other-${i}`}, 'cancelled', ${NOW}, ${NOW})
    `);
  }
  await expectMutationCode(
    () =>
      sendFriendRequestMutation.run(
        { tx, env: aliceEnv },
        { requestId: 'req-over-limit', toUserId: BOB }
      ),
    FRIENDS_COOLDOWN
  );
}

test('sendFriendRequest enforces privacy, cooldown, contact restriction, and daily limits', async () => {
  const db = await openFriendsTestDb();
  try {
    await assertPrivacyAndBlockChecks(db);
    await assertServerRequestLimits(db);
  } finally {
    await db.disconnect();
  }
});

test('cancelFriendRequest closes sibling pending requests and falls back by toUserId when deduplicated', async () => {
  const db = await openFriendsTestDb();
  try {
    const aliceEnv = serverEnv(ALICE);
    const bobEnv = serverEnv(BOB);
    await db.run(sql`
      INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
      VALUES
        ('req-canonical', ${ALICE}, ${BOB}, 'pending', '2026-01-01T00:00:00.000Z', ${NOW}),
        ('req-optimistic', ${ALICE}, ${BOB}, 'pending', '2026-01-01T00:00:01.000Z', ${NOW})
    `);
    await cancelFriendRequestMutation.run(
      { tx: db, env: aliceEnv },
      { requestId: 'req-optimistic', toUserId: BOB }
    );
    const remaining = await db.query(sql<{ readonly id: string }>`
      SELECT id FROM friends_requests
      WHERE from_user_id = ${ALICE} AND to_user_id = ${BOB} AND status = 'pending'
    `);
    expect(remaining).toEqual([]);

    await sendFriendRequestMutation.run(
      { tx: db, env: aliceEnv },
      { requestId: 'req-server-only', toUserId: CARA }
    );
    await expectMutationCode(
      () =>
        cancelFriendRequestMutation.run(
          { tx: db, env: bobEnv },
          { requestId: 'req-missing-local', toUserId: CARA }
        ),
      FRIENDS_NOT_FOUND
    );
    await cancelFriendRequestMutation.run(
      { tx: db, env: aliceEnv },
      { requestId: 'req-missing-local', toUserId: CARA }
    );
    const serverRow = await db.query(sql<{ readonly status: string }>`
      SELECT status FROM friends_requests WHERE id = 'req-server-only'
    `);
    expect(serverRow).toEqual([{ status: 'cancelled' }]);
  } finally {
    await db.disconnect();
  }
});

test('sendFriendRequest from a second device is recorded as cancelled so that device stops showing it as pending', async () => {
  const db = await openFriendsTestDb();
  try {
    const aliceEnv = serverEnv(ALICE);
    await sendFriendRequestMutation.run(
      { tx: db, env: aliceEnv },
      { requestId: 'req-first-device', toUserId: BOB }
    );
    await sendFriendRequestMutation.run(
      { tx: db, env: aliceEnv },
      { requestId: 'req-second-device', toUserId: BOB }
    );
    await sendFriendRequestMutation.run(
      { tx: db, env: aliceEnv },
      { requestId: 'req-first-device', toUserId: BOB }
    );
    const rows = await db.query(sql<{
      readonly id: string;
      readonly status: string;
    }>`
      SELECT id, status FROM friends_requests
      WHERE from_user_id = ${ALICE} AND to_user_id = ${BOB} ORDER BY id
    `);
    expect(rows).toEqual([
      { id: 'req-first-device', status: 'pending' },
      { id: 'req-second-device', status: 'cancelled' },
    ]);
  } finally {
    await db.disconnect();
  }
});
