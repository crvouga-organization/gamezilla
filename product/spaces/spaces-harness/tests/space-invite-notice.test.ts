import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { NOTIFICATIONS_TABLES } from '@product/notifications-shared/tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACE_TABLES } from '@product/space-server-harness/space-tables';
import { spaceInviteNoticeConsumer } from '@product/spaces-server/space-invite-notice';
import { addSpaceUserMutation } from '@product/spaces-shared/add-space-user-mutation';
import { removeSpaceUserMutation } from '@product/spaces-shared/remove-space-user-mutation';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';
import { stopSpaceMutation } from '@product/spaces-shared/stop-space-mutation';

const SPACE = 'f724f291-a735-477a-b014-e07c4d070f8c';
const HOST = 'host';
const FRIEND = 'friend';
const STRANGER = 'stranger';
const MINUTE_MS = 60_000;

type InboxRow = {
  readonly title: string;
  readonly deep_link_path: string;
  readonly deep_link_params: unknown;
  readonly created_at: string;
  readonly read_at: string | null;
};

async function openFriendsDb(at: string) {
  const db = await openConformanceDb([
    ...SPACE_TABLES,
    ...PROFILE_TABLES,
    ...NOTIFICATIONS_TABLES,
  ]);
  await db.run(sql`
    INSERT INTO profile (id, username, created_at, updated_at)
    VALUES (${HOST}, ${'avery'}, ${at}, ${at})`);
  await db.run(sql`
    INSERT INTO friends_friendships (id, user_low, user_high, created_at, updated_at)
    VALUES (${'pair'}, ${FRIEND}, ${HOST}, ${at}, ${at})`);
  return db;
}

async function openInviteWorld() {
  const { clock } = createHarnessClock({ startMs: Date.UTC(2026, 11, 28) });
  let ids = 0;
  const createId = () => `invite-${++ids}`;
  const db = await openFriendsDb(new Date(clock.now()).toISOString());
  const registry = new OutboxConsumerRegistry();
  registry.register(spaceInviteNoticeConsumer);
  const env: MutationEnv = {
    actorId: HOST,
    deviceId: 'device',
    accountId: HOST,
    isAnon: false,
    now: () => new Date(clock.now()),
    serverNow: () => new Date(clock.now()),
    createId,
  };
  const asHost = (
    work: (ctx: {
      readonly tx: ReturnType<typeof wrapMutationDb>['tx'];
      readonly env: MutationEnv;
    }) => Promise<unknown>
  ) =>
    db.transaction(async (raw) => {
      await work({ tx: wrapMutationDb(raw, env).tx, env });
    });
  await asHost((ctx) => startSpaceMutation.run(ctx, { spaceId: SPACE }));
  return {
    clock,
    block: () =>
      db.run(
        sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('block',${FRIEND},${HOST})`
      ),
    add: (userId: string) =>
      asHost((ctx) =>
        addSpaceUserMutation.run(ctx, { spaceId: SPACE, userId })
      ),
    remove: (userId: string) =>
      asHost((ctx) =>
        removeSpaceUserMutation.run(ctx, { spaceId: SPACE, userId })
      ),
    stop: () => asHost((ctx) => stopSpaceMutation.run(ctx, { spaceId: SPACE })),
    deliver: async () =>
      (await drainOutbox({ db, clock, createId, registry })).notifyUserIds,
    read: () =>
      db.run(
        sql`UPDATE notifications SET read_at = ${new Date(clock.now()).toISOString()}`
      ),
    inbox: (userId: string) =>
      db.query(sql<InboxRow>`
        SELECT title, deep_link_path, deep_link_params, created_at, read_at
          FROM notifications
         WHERE user_id = ${userId} AND active IS TRUE`),
    close: () => db.disconnect(),
  };
}

test('a friend invited to a space is told in their inbox, and the item opens the space', async () => {
  const world = await openInviteWorld();
  try {
    await world.add(FRIEND);
    expect([...(await world.deliver())]).toEqual([FRIEND]);
    const [item, ...others] = await world.inbox(FRIEND);
    expect(others).toEqual([]);
    expect(item?.title).toBe('@avery invited you to play');
    expect(item?.deep_link_path).toBe('/space/[id]');
    expect(JSON.stringify(item?.deep_link_params)).toContain(SPACE);
    expect(await world.inbox(HOST)).toEqual([]);
  } finally {
    await world.close();
  }
});

test('inviting again soon after tells nobody twice, and later it is new again', async () => {
  const world = await openInviteWorld();
  try {
    await world.add(FRIEND);
    await world.deliver();
    await world.read();
    const seen = await world.inbox(FRIEND);
    expect(seen).toHaveLength(1);

    world.clock.advance(9 * MINUTE_MS);
    await world.add(FRIEND);
    expect([...(await world.deliver())]).toEqual([]);
    expect(await world.inbox(FRIEND)).toEqual(seen);

    world.clock.advance(MINUTE_MS);
    await world.add(FRIEND);
    expect([...(await world.deliver())]).toEqual([FRIEND]);
    const [again, ...others] = await world.inbox(FRIEND);
    expect(others).toEqual([]);
    expect(again?.read_at).toBeNull();
    expect(Date.parse(again?.created_at ?? '')).toBe(world.clock.now());
  } finally {
    await world.close();
  }
});

test('someone who is not a friend is added without anything in their inbox', async () => {
  const world = await openInviteWorld();
  try {
    await world.add(STRANGER);
    expect([...(await world.deliver())]).toEqual([]);
    expect(await world.inbox(STRANGER)).toEqual([]);
  } finally {
    await world.close();
  }
});

test.each([
  ['taken back', 'remove'],
  ['to a space that has stopped', 'stop'],
] as const)(
  'an invite %s before it arrives tells nobody',
  async (_when, how) => {
    const world = await openInviteWorld();
    try {
      await world.add(FRIEND);
      await (how === 'remove' ? world.remove(FRIEND) : world.stop());
      expect([...(await world.deliver())]).toEqual([]);
      expect(await world.inbox(FRIEND)).toEqual([]);
    } finally {
      await world.close();
    }
  }
);

test('a block before delivery cancels an invitation already in the outbox', async () => {
  const world = await openInviteWorld();
  try {
    await world.add(FRIEND);
    await world.block();
    expect([...(await world.deliver())]).toEqual([]);
    expect(await world.inbox(FRIEND)).toEqual([]);
  } finally {
    await world.close();
  }
});
