import { afterAll, beforeEach, expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { pruneOperations } from '@platform/sync-engine-server/operation-store';
import {
  ALICE,
  BOB,
  DAY_MS,
  openReplayHarness,
} from './hostile-mutation-replay-fixture';

const h = await openReplayHarness();

afterAll(async () => {
  await h.state.db.disconnect();
});

beforeEach(async () => {
  await h.reset();
});

test('blockUser and unblockUser forged createdAt replays cannot re-block, unblock, reset reports, or duplicate outbox events', async () => {
  const blockPayload = { userId: BOB, blockId: 'b-1', report: 'harassment' };
  expect(
    (
      await h.send({
        id: 'm-block-1',
        name: 'blockUser',
        payload: blockPayload,
      })
    ).status
  ).toBe('applied');
  expect(
    (
      await h.send({
        id: 'm-unblock-1',
        name: 'unblockUser',
        payload: { userId: BOB },
        seq: 2,
      })
    ).status
  ).toBe('applied');

  const outboxBefore = await h.countRows('outbox_events');
  const reviewedAt = new Date(h.state.nowMs + DAY_MS).toISOString();
  await h.state.db.run(sql`
    UPDATE friends_reports SET decision = ${'dismiss'}, reviewed_at = ${reviewedAt}
     WHERE reporter_id = ${ALICE} AND subject_id = ${BOB}
  `);
  await h.pruneReceipts();

  await h.replayForged({
    id: 'm-block-1',
    name: 'blockUser',
    payload: blockPayload,
  });
  const [blockRow] = await h.state.db.query(
    sql<{ deleted_at: string | null }>`
      SELECT deleted_at FROM friends_blocks WHERE blocker_id = ${ALICE} AND blocked_id = ${BOB}
    `
  );
  const [reportRow] = await h.state.db.query(
    sql<{ decision: string | null }>`
      SELECT decision FROM friends_reports WHERE reporter_id = ${ALICE} AND subject_id = ${BOB}
    `
  );
  expect(blockRow?.deleted_at).not.toBeNull();
  expect(reportRow?.decision).toBe('dismiss');
  expect(await h.countRows('outbox_events')).toBe(outboxBefore);

  await verifyReblocked(outboxBefore);
});

async function verifyReblocked(outboxBefore: number) {
  const reblockAt = new Date(h.state.nowMs).toISOString();
  await h.state.db.run(sql`
    UPDATE friends_blocks SET deleted_at = ${null}, updated_at = ${reblockAt}
     WHERE blocker_id = ${ALICE} AND blocked_id = ${BOB}
  `);
  await h.replayForged({
    id: 'm-unblock-1',
    name: 'unblockUser',
    payload: { userId: BOB },
  });
  const [stillBlocked] = await h.state.db.query(
    sql<{ deleted_at: string | null }>`
      SELECT deleted_at FROM friends_blocks WHERE blocker_id = ${ALICE} AND blocked_id = ${BOB}
    `
  );
  expect(stillBlocked?.deleted_at).toBeNull();
  expect(await h.countRows('outbox_events')).toBe(outboxBefore);
}

test('sendFriendRequest and acceptFriendRequest forged replays cannot duplicate requests, friendships, or outbox events', async () => {
  expect(
    (
      await h.send({
        id: 'm-freq-1',
        name: 'sendFriendRequest',
        payload: { requestId: 'fr-1', toUserId: BOB },
      })
    ).status
  ).toBe('applied');
  expect(
    (
      await h.send({
        id: 'm-facc-1',
        name: 'acceptFriendRequest',
        payload: { requestId: 'fr-1' },
        actorId: BOB,
        clientId: 'phone-bob',
      })
    ).status
  ).toBe('applied');

  const outboxBefore = await h.countRows('outbox_events');
  await h.pruneReceipts();
  await h.replayForged({
    id: 'm-freq-1',
    name: 'sendFriendRequest',
    payload: { requestId: 'fr-1', toUserId: BOB },
  });
  await h.replayForged({
    id: 'm-facc-1',
    name: 'acceptFriendRequest',
    payload: { requestId: 'fr-1' },
    actorId: BOB,
    clientId: 'phone-bob',
  });
  expect(await h.countRows('friends_requests')).toBe(1);
  expect(await h.countRows('friends_friendships')).toBe(1);
  expect(await h.countRows('outbox_events')).toBe(outboxBefore);
});

test('confirmAccountDeletion and requestPersonalDataExport forged replays cannot reset timestamps or duplicate outbox events', async () => {
  expect(
    (
      await h.send({
        id: 'm-export-1',
        name: 'requestPersonalDataExport',
        payload: {},
      })
    ).status
  ).toBe('applied');
  expect(
    (
      await h.send({
        id: 'm-delete-1',
        name: 'confirmAccountDeletion',
        payload: { confirmed: true },
        seq: 2,
      })
    ).status
  ).toBe('applied');

  const [before] = await h.state.db.query(
    sql<{
      deletion_at: string | null;
      erase_by: string | null;
      export_status: string | null;
    }>`
      SELECT deletion_at, erase_by, export_status FROM profile_account_privacy WHERE owner_id = ${ALICE}
    `
  );
  const outboxBefore = await h.countRows('outbox_events');
  await h.pruneReceipts();

  await h.replayForged({
    id: 'm-export-1',
    name: 'requestPersonalDataExport',
    payload: {},
  });
  await h.replayForged({
    id: 'm-delete-1',
    name: 'confirmAccountDeletion',
    payload: { confirmed: true },
  });

  const [after] = await h.state.db.query(
    sql<{
      deletion_at: string | null;
      erase_by: string | null;
      export_status: string | null;
    }>`
      SELECT deletion_at, erase_by, export_status FROM profile_account_privacy WHERE owner_id = ${ALICE}
    `
  );
  expect(after).toEqual(before);
  expect(await h.countRows('outbox_events')).toBe(outboxBefore);
});

test('addSpaceUser, joinSpace, and leaveSpace forged replays cannot restore membership or duplicate outbox events', async () => {
  await seedJoinedSpace();
  expect(
    (
      await h.send({
        id: 'm-leave-1',
        name: 'leaveSpace',
        payload: { spaceId: 'sp-1' },
        actorId: BOB,
        clientId: 'phone-bob',
        seq: 2,
      })
    ).status
  ).toBe('applied');

  const outboxBefore = await h.countRows('outbox_events');
  await h.pruneReceipts();

  await h.replayForged({
    id: 'm-add-1',
    name: 'addSpaceUser',
    payload: { spaceId: 'sp-1', userId: BOB },
  });
  await h.replayForged({
    id: 'm-join-1',
    name: 'joinSpace',
    payload: { spaceId: 'sp-1' },
    actorId: BOB,
    clientId: 'phone-bob',
  });
  await h.replayForged({
    id: 'm-leave-1',
    name: 'leaveSpace',
    payload: { spaceId: 'sp-1' },
    actorId: BOB,
    clientId: 'phone-bob',
  });

  const [seat] = await h.state.db.query(
    sql<{ deleted_at: string | null; joined: boolean }>`
      SELECT deleted_at, joined FROM spaces_users WHERE space_id = ${'sp-1'} AND user_id = ${BOB}
    `
  );
  expect(seat?.deleted_at).not.toBeNull();
  expect(seat?.joined).toBe(false);
  expect(await h.countRows('outbox_events')).toBe(outboxBefore);
});

test('completeGameLesson and resetGameLessonProgress forged replays cannot overwrite newer lesson state', async () => {
  expect(
    (
      await h.send({
        id: 'm-lesson-complete-1',
        name: 'completeGameLesson',
        payload: { game: 'chess', lesson: 'opening-1' },
      })
    ).status
  ).toBe('applied');
  expect(
    (
      await h.send({
        id: 'm-lesson-reset-1',
        name: 'resetGameLessonProgress',
        payload: { game: 'chess' },
        seq: 2,
      })
    ).status
  ).toBe('applied');

  await h.pruneReceipts();
  await h.replayForged({
    id: 'm-lesson-complete-1',
    name: 'completeGameLesson',
    payload: { game: 'chess', lesson: 'opening-1' },
  });
  const [afterCompleteReplay] = await h.state.db.query(
    sql<{ deleted_at: string | null }>`
      SELECT deleted_at FROM game_lesson_completions WHERE id = ${'alice:chess:opening-1'}
    `
  );
  expect(afterCompleteReplay?.deleted_at).not.toBeNull();

  expect(
    (
      await h.send({
        id: 'm-lesson-complete-2',
        name: 'completeGameLesson',
        payload: { game: 'chess', lesson: 'opening-1' },
        seq: 3,
      })
    ).status
  ).toBe('applied');
  await h.replayForged({
    id: 'm-lesson-reset-1',
    name: 'resetGameLessonProgress',
    payload: { game: 'chess' },
  });
  const [afterResetReplay] = await h.state.db.query(
    sql<{ deleted_at: string | null }>`
      SELECT deleted_at FROM game_lesson_completions WHERE id = ${'alice:chess:opening-1'}
    `
  );
  expect(afterResetReplay?.deleted_at).toBeNull();
});

test('startCheckout server operation forged replay cannot re-accept after operation pruning', async () => {
  const payload = { returnUrl: 'https://example.test/billing/return' };
  expect(
    (await h.send({ id: 'm-checkout-1', name: 'startCheckout', payload }))
      .status
  ).toBe('applied');
  await h.state.db.run(sql`
    UPDATE sync_engine_operations
       SET status = ${'succeeded'}, completed_at = ${new Date(h.state.nowMs).toISOString()}
     WHERE mutation_id = ${'m-checkout-1'}
  `);

  await h.pruneReceipts();
  await pruneOperations(h.state.db, DAY_MS, h.state.nowMs);
  expect(await h.countRows('sync_engine_operations')).toBe(0);

  await h.replayForged({
    id: 'm-checkout-1',
    name: 'startCheckout',
    payload,
  });
  expect(await h.countRows('sync_engine_operations')).toBe(0);
});

test('a rejected product mutation stays rejected with forged createdAt while receipt exists', async () => {
  const payload = { userId: ALICE, blockId: 'self-block' };
  const first = await h.send({
    id: 'm-self-block',
    name: 'blockUser',
    payload,
  });
  expect(first.status).toBe('rejected');

  h.state.nowMs += DAY_MS;
  const replayed = await h.send({
    id: 'm-self-block',
    name: 'blockUser',
    payload,
    createdAtMs: h.state.nowMs,
  });
  expect(replayed.status).toBe('rejected');
});

async function seedJoinedSpace() {
  const now = new Date(h.state.nowMs).toISOString();
  await h.state.db.run(sql`
    INSERT INTO spaces (id, host_id, host_member_id, host_account_id, visibility, discoverable, created_at, updated_at)
    VALUES (${'sp-1'}, ${'dev-alice'}, ${ALICE}, ${ALICE}, ${'public'}, ${false}, ${now}, ${now})
  `);
  await h.state.db.run(sql`
    INSERT INTO friends_friendships (id, user_low, user_high, created_at, updated_at, source_request_id)
    VALUES (${'alice:bob'}, ${ALICE}, ${BOB}, ${now}, ${now}, ${'fr-seed'})
  `);

  expect(
    (
      await h.send({
        id: 'm-add-1',
        name: 'addSpaceUser',
        payload: { spaceId: 'sp-1', userId: BOB },
      })
    ).status
  ).toBe('applied');
  expect(
    (
      await h.send({
        id: 'm-join-1',
        name: 'joinSpace',
        payload: { spaceId: 'sp-1' },
        actorId: BOB,
        clientId: 'phone-bob',
      })
    ).status
  ).toBe('applied');
}
