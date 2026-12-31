import { expect, test } from 'bun:test';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import sql from '@platform/sql-shared/sql';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { HandleFriendsNotificationsActionUseCase } from '@product/friends-server/handle-friends-notifications-action-use-case';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const STAMP = '2026-10-01T00:00:00.000Z';

function makeClock() {
  return { now: () => 1_790_812_800_000 };
}

function makeIds() {
  let n = 0;
  return () => `id-${String(++n)}`;
}

async function seedPendingRequest() {
  const db = await openConformanceDb([
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
    ...OUTBOX_TABLES,
    syncEngineTopicSeq,
  ]);
  await db.run(sql`
    INSERT INTO profile (id, created_at, updated_at, username, username_norm)
    VALUES
      (${'alice'}, ${STAMP}, ${STAMP}, ${'Alice'}, ${'alice'}),
      (${'bob'}, ${STAMP}, ${STAMP}, ${'Bob'}, ${'bob'})
  `);
  await db.run(sql`
    INSERT INTO friends_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
    VALUES (${'req-1'}, ${'alice'}, ${'bob'}, ${'pending'}, ${STAMP}, ${STAMP})
  `);
  return db;
}

test('accepting a friend request via notifications returns row images for requests, friendships, and profiles', async () => {
  const db = await seedPendingRequest();
  try {
    const result = await new HandleFriendsNotificationsActionUseCase(db, {
      clock: makeClock(),
      createId: makeIds(),
    }).execute({
      actorId: 'bob',
      deviceId: 'device-bob',
      actionId: 'accept',
      requestId: 'req-1',
    });

    expect(result.userIds).toEqual(['alice', 'bob']);
    expect(result.tables).toEqual([
      'friends_friendships',
      'friends_requests',
      'profile',
    ]);
    expect(Object.keys(result.rows ?? {}).sort()).toEqual([
      'friends_friendships',
      'friends_requests',
      'profile',
    ]);
    expect(result.rows?.['friends_requests']).toHaveLength(1);
    expect(result.rows?.['friends_friendships']).toHaveLength(1);
    expect(result.rows?.['profile']?.map((row) => row['id']).sort()).toEqual([
      'alice',
      'bob',
    ]);
    const outbox = await db.query(
      sql<{ readonly id: string }>`SELECT id FROM outbox_events`
    );
    expect(outbox.map((row) => row.id)).toEqual([
      'friends.outbox/request-accepted:req-1',
    ]);
  } finally {
    await db.disconnect();
  }
});

test('declining a friend request via notifications returns row images for friends_requests', async () => {
  const db = await seedPendingRequest();
  try {
    const result = await new HandleFriendsNotificationsActionUseCase(db, {
      clock: makeClock(),
      createId: makeIds(),
    }).execute({
      actorId: 'bob',
      deviceId: 'device-bob',
      actionId: 'decline',
      requestId: 'req-1',
    });

    expect(result.userIds).toEqual(['alice', 'bob']);
    expect(result.tables).toEqual(['friends_requests']);
    expect(Object.keys(result.rows ?? {})).toEqual(['friends_requests']);
    expect(result.rows?.['friends_requests']?.[0]?.['status']).toBe('declined');
    const outbox = await db.query(
      sql<{ readonly id: string }>`SELECT id FROM outbox_events`
    );
    expect(outbox.map((row) => row.id)).toEqual([
      'friends.outbox/request-closed:req-1',
    ]);
  } finally {
    await db.disconnect();
  }
});

test('refusing an unknown friends notification action never repeats the caller-supplied action id', async () => {
  const db = await seedPendingRequest();
  try {
    const refusal = await new HandleFriendsNotificationsActionUseCase(db, {
      clock: makeClock(),
      createId: makeIds(),
    })
      .execute({
        actorId: 'bob',
        deviceId: 'device-bob',
        actionId: 'zqbob-private-text',
        requestId: 'req-1',
      })
      .catch((error: unknown) => error);

    expect(refusal).toMatchObject({ code: 'NOTIFICATIONS_UNKNOWN_ACTION' });
    expect(refusal instanceof Error ? refusal.message : '').not.toContain(
      'zqbob'
    );
  } finally {
    await db.disconnect();
  }
});
