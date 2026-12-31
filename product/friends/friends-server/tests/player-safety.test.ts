import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { blockUserMutation } from '@product/friends-shared/block-user-mutation';
import { sendFriendRequestMutation } from '@product/friends-shared/send-friend-request-mutation';
import { claimUsernameMutation } from '@product/profile-shared/claim-username-mutation';
import { applyMutation, openFriendsDb } from './friendship-harness';

async function setup() {
  const db = await openFriendsDb();
  await db.run(
    sql`CREATE TABLE matchmaking_owners(id TEXT PRIMARY KEY,current_id TEXT,available BOOLEAN,created_at TEXT,updated_at TEXT,deleted_at TEXT)`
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

test('even three established reporters cannot limit another player without review', async () => {
  const ctx = await setup();
  const { db } = ctx;
  for (const id of ['r1', 'r2', 'r3']) {
    await db.run(
      sql`INSERT INTO profile(id,created_at) VALUES (${id},'2020-01-01')`
    );
    await db.run(
      sql`INSERT INTO friends_reports(id,reporter_id,subject_id,reason,created_at) VALUES (${id},${id},'alice','spam',${new Date(ctx.nowMs).toISOString()})`
    );
  }
  const send = (nowMs: number) =>
    applyMutation({
      ...ctx,
      nowMs,
      mutation: sendFriendRequestMutation,
      input: { requestId: 'new', toUserId: 'bob' },
    });
  expect(await send(ctx.nowMs)).toBe('ok');
});

test('the reporting quota never disables a standalone block', async () => {
  const ctx = await setup();
  const { db } = ctx;
  for (let index = 0; index < 30; index++) {
    const id = String(index);
    await db.run(
      sql`INSERT INTO friends_reports(id,reporter_id,subject_id,reason,created_at) VALUES (${id},'alice',${id},'spam',${new Date(ctx.nowMs).toISOString()})`
    );
  }
  const block = (report?: string) =>
    applyMutation({
      ...ctx,
      mutation: blockUserMutation,
      input: { userId: 'bob', blockId: 'new-block', report },
    });
  expect(
    await applyMutation({
      ...ctx,
      mutation: blockUserMutation,
      input: { userId: 'bob', report: 'spam', reportOnly: true },
    })
  ).toBe('REPORT_LIMIT');
  expect(await block('spam')).toBe('REPORT_LIMIT');
  expect(await block()).toBe('ok');
  expect(
    await db.query(
      sql<{
        blocked_id: string;
      }>`SELECT blocked_id FROM friends_blocks WHERE deleted_at IS NULL`
    )
  ).toEqual([{ blocked_id: 'bob' }]);
});

test('a malformed report cannot fall back to blocking the player', async () => {
  const ctx = await setup();
  const report = { userId: 'bob', report: 'spam', reportOnly: true };
  for (const input of [
    { ...report, blockId: 'unexpected' },
    { ...report, note: 'unreviewed text' },
    { userId: 'bob', reportOnly: true },
    { userId: 'bob', blockId: 'unexpected', report: 'spam', report_only: true },
  ]) {
    await expect(
      applyMutation({ ...ctx, mutation: blockUserMutation, input })
    ).rejects.toThrow('invalid args');
  }
  expect(
    await ctx.db.query(sql<{ id: string }>`SELECT id FROM friends_blocks`)
  ).toEqual([]);
});

test('a private cheating report has no social effect or public event', async () => {
  const ctx = await setup();
  await ctx.db.run(
    sql`INSERT INTO friends_requests(id,from_user_id,to_user_id,status) VALUES ('r','bob','alice','pending')`
  );
  const send = () =>
    applyMutation({
      ...ctx,
      mutation: blockUserMutation,
      input: {
        userId: 'bob',
        report: 'cheating',
        reportOnly: true,
      },
    });
  expect(await send()).toBe('ok');
  expect(await send()).toBe('ok');
  expect(
    await ctx.db.query(
      sql<Record<string, unknown>>`SELECT reason,decision FROM friends_reports`
    )
  ).toEqual([{ reason: 'cheating', decision: null }]);
  expect(
    await ctx.db.query(
      sql<Record<string, unknown>>`SELECT status FROM friends_requests`
    )
  ).toEqual([{ status: 'pending' }]);
  expect(
    await ctx.db.query(
      sql<Record<string, unknown>>`SELECT id FROM friends_blocks`
    )
  ).toEqual([]);
  expect(
    await ctx.db.query(
      sql<Record<string, unknown>>`SELECT id FROM outbox_events`
    )
  ).toEqual([]);
  expect(
    await ctx.db.query(
      sql<Record<string, unknown>>`SELECT id FROM matchmaking_owners`
    )
  ).toEqual([]);
});

test('the server refuses look-alike handles and disguised profanity before writing a profile', async () => {
  const ctx = await setup();
  const claim = (username: string) =>
    applyMutation({
      ...ctx,
      mutation: claimUsernameMutation,
      input: { username },
    });
  for (const handle of [
    '4d_m1n',
    's_u_p_p_0_r_t',
    'm0derator7',
    'sh1thead_99',
    'f_u_c_k',
  ]) {
    expect(await claim(handle)).toBe('USERNAME_BLOCKED');
  }
  expect(await claim('аdmin')).toBe('USERNAME_INVALID_FORMAT');
  expect(await claim('ｍoderator')).toBe('USERNAME_BLOCKED');
  expect(
    await ctx.db.query(
      sql<
        Record<string, unknown>
      >`SELECT username FROM profile WHERE id='alice'`
    )
  ).toEqual([{ username: null }]);
});
