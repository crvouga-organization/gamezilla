import { expect, test } from 'bun:test';
import { blockUserMutation } from '@libs/friends-shared-ts/block-user-mutation';
import { sendFriendRequestMutation } from '@libs/friends-shared-ts/send-friend-request-mutation';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { applyMutation, openFriendsDb } from './friendship-harness';

async function setup() {
  const db = await openFriendsDb();
  await db.run(
    sql`CREATE TABLE matchmaking_owners(id TEXT PRIMARY KEY,current_id TEXT,available BOOLEAN,created_at TEXT,updated_at TEXT,deleted_at TEXT)`
  );
  await db.run(
    sql`CREATE TABLE profile(id TEXT PRIMARY KEY, username TEXT,deleted_at TEXT)`
  );
  await db.run(sql`INSERT INTO profile(id) VALUES ('bob'),('alice')`);
  return { db, actorId: 'alice', nowMs: 1800000000000, server: true };
}

test('reports are private, deduplicated and cancel contact', async () => {
  const ctx = await setup();
  const { db } = ctx;
  await db.run(
    sql`INSERT INTO friends_requests (id,from_user_id,to_user_id,status) VALUES ('r','bob','alice','pending')`
  );
  const report = (reason: string, userId = 'bob') =>
    applyMutation({
      ...ctx,
      mutation: blockUserMutation,
      input: { userId, blockId: 'block', report: reason },
    });
  await expect(report('custom message')).rejects.toThrow('invalid args');
  expect(await report('spam', 'alice')).toBe('FRIENDS_SELF');
  expect(await report('spam', 'missing')).toBe('FRIENDS_NOT_FOUND');
  expect(await report('spam')).toBe('ok');
  expect(await report('harassment')).toBe('ok');
  expect(
    await db.query(
      sql<
        Record<string, unknown>
      >`SELECT reporter_id,subject_id,reason FROM friends_reports`
    )
  ).toEqual([
    { reporter_id: 'alice', subject_id: 'bob', reason: 'harassment' },
  ]);
  expect(
    await db.query(
      sql<Record<string, unknown>>`SELECT status FROM friends_requests`
    )
  ).toEqual([{ status: 'cancelled' }]);
  expect(
    await db.query(
      sql<
        Record<string, unknown>
      >`SELECT blocked_id FROM friends_blocks WHERE deleted_at IS NULL`
    )
  ).toEqual([{ blocked_id: 'bob' }]);
});

test('cancelled requests still consume the daily allowance', async () => {
  const ctx = await setup();
  const { db } = ctx;
  await db.run(
    sql`CREATE TABLE profile_privacy_settings(id TEXT,owner_id TEXT,deleted_at TEXT,friend_requests_policy TEXT,profile_visibility TEXT,activity_visibility TEXT,friends_visibility TEXT,matches_visibility TEXT,stats_visibility TEXT,presence_visibility TEXT,account_private BOOLEAN,space_invites_policy TEXT)`
  );
  for (let i = 0; i < 20; i++)
    await db.run(
      sql`INSERT INTO friends_requests(id,from_user_id,to_user_id,status,created_at) VALUES (${String(i)},'alice','other','cancelled',${new Date(ctx.nowMs).toISOString()})`
    );
  const send = (nowMs: number) =>
    applyMutation({
      ...ctx,
      nowMs,
      mutation: sendFriendRequestMutation,
      input: { requestId: 'new', toUserId: 'bob' },
    });
  expect(await send(ctx.nowMs)).toBe('FRIENDS_COOLDOWN');
  expect(await send(ctx.nowMs + 86400001)).toBe('ok');
});
