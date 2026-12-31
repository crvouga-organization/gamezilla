import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import sql from '@platform/sql-shared/sql';
import type {
  MutationCtx,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { FRIENDS_BLOCK_RELATION } from '@product/friends-shared/block-relation';
import { BlockChanged } from '@product/friends-shared/friends-outbox-messages';
import { openConformanceDb } from '@product/permissions-shared/world';
import { createInProcessRoomNode } from '@product/space-server-harness/in-process-room-node';
import { SPACE_TABLES } from '@product/space-server-harness/space-tables';
import { registerSpaceRestrictions } from '@product/spaces-server/space-restrictions';
import { registerSpaceWithdrawal } from '@product/spaces-server/space-withdrawal-consumer';
import { joinSpaceMutation } from '@product/spaces-shared/join-space-mutation';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { ApplySpaceRestrictions } from '@product/spaces-shared/space-service-command';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';

const SPACE = 'f724f291-a735-477a-b014-e07c4d070f8c';
const HOST = 'bd77dc60-49af-491b-91d4-21e8856ca939';
const GUEST = '0b6f1f52-52f4-4c43-9d55-0d4d4a6d8a57';
const TOPIC = `space:${SPACE}`;
const UNTIL_EVERYTHING_IS_RETRIED_MS = 400_000;

type Pace = 'at once' | 'late';

function withSlowPairs(rooms: RoomServicePort) {
  let slow: { sent: () => void; arrives: Promise<void> } | null = null;
  return {
    rooms: {
      ...rooms,
      send: async (...args: Parameters<RoomServicePort['send']>) => {
        const underWay = ApplySpaceRestrictions.is(args[2]) ? slow : null;
        if (underWay !== null) slow = null;
        underWay?.sent();
        await underWay?.arrives;
        return rooms.send(...args);
      },
    } satisfies RoomServicePort,
    slowNextPairs: () => {
      const sent = Promise.withResolvers<void>();
      const arrival = Promise.withResolvers<void>();
      slow = { sent: sent.resolve, arrives: arrival.promise };
      return { sent: sent.promise, arrive: arrival.resolve };
    },
  };
}

async function openServer() {
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  let ids = 0;
  const createId = () => `restrictions-${String(++ids).padStart(4, '0')}`;
  const db = await openConformanceDb(SPACE_TABLES);
  await reconcileOutbox(db);
  const node = createInProcessRoomNode(
    { clock, timers, createId, seed: 1n, random: () => 0.5 },
    { games: [], gateway: { roomGrants: () => Promise.resolve([]) } }
  );
  const { rooms, slowNextPairs } = withSlowPairs(node.services);
  const registry = new OutboxConsumerRegistry();
  registerSpaceWithdrawal(registry, rooms, FRIENDS_BLOCK_RELATION);
  registerSpaceRestrictions(registry, rooms, FRIENDS_BLOCK_RELATION);
  const as = async (
    actorId: string,
    run: (ctx: MutationCtx) => Promise<unknown>
  ) => {
    await db.transaction(async (raw) => {
      const env: MutationEnv = {
        actorId,
        deviceId: actorId,
        accountId: null,
        isAnon: true,
        now: () => new Date(clock.now()),
        serverNow: () => new Date(clock.now()),
        createId,
      };
      await run({ tx: wrapMutationDb(raw, env).tx, env });
    });
    await drainOutbox({ db, clock, createId, registry });
  };
  return {
    as,
    slowNextPairs,
    settle: async () => {
      clock.advance(UNTIL_EVERYTHING_IS_RETRIED_MS);
      await drainOutbox({ db, clock, createId, registry });
    },
    keptApart: async () =>
      SpaceMembersRoomAttr.restrictions.from(await node.services.read(TOPIC))
        .length > 0,
    close: async () => {
      node.dispose();
      await db.disconnect();
    },
  };
}

function announceBlockChange(ctx: MutationCtx): Promise<void> {
  return new Outbox(ctx).send({
    id: `friends.outbox/block-changed:${ctx.env.createId()}`,
    message: BlockChanged({ blockerId: HOST, blockedId: GUEST }),
  });
}

async function block(ctx: MutationCtx): Promise<void> {
  const { createId, now } = ctx.env;
  await ctx.tx.run(sql`
    INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, deleted_at)
    VALUES (${createId()}, ${HOST}, ${GUEST}, ${now().toISOString()}, ${null})
    ON CONFLICT (blocker_id, blocked_id) DO UPDATE SET deleted_at = ${null}
  `);
  await announceBlockChange(ctx);
}

async function unblock(ctx: MutationCtx): Promise<void> {
  await ctx.tx.run(sql`
    UPDATE friends_blocks SET deleted_at = ${ctx.env.now().toISOString()}
    WHERE blocker_id = ${HOST} AND deleted_at IS NULL
  `);
  await announceBlockChange(ctx);
}

async function openSpace() {
  const { as, ...server } = await openServer();
  const args = { spaceId: SPACE };
  await as(HOST, (ctx) => startSpaceMutation.run(ctx, args));
  await as(GUEST, (ctx) => joinSpaceMutation.run(ctx, args));
  return {
    ...server,
    block: () => as(HOST, block),
    unblock: () => as(HOST, unblock),
  };
}

async function changeTwice(first: 'block' | 'unblock', pace: Pace) {
  const space = await openSpace();
  try {
    if (first === 'unblock') await space.block();
    const call = pace === 'late' ? space.slowNextPairs() : null;
    const older = space[first]();
    await (call === null ? older : call.sent);
    await space[first === 'block' ? 'unblock' : 'block']();
    call?.arrive();
    await older;
    await space.settle();
    return await space.keptApart();
  } finally {
    await space.close();
  }
}

// regression: late-block-news-undid-a-newer-block
test.each(['at once', 'late'] as const)(
  'somebody unblocked again may play when the room hears of the block %s',
  async (pace) => {
    expect(await changeTwice('block', pace)).toBe(false);
  }
);

test.each(['at once', 'late'] as const)(
  'somebody blocked again is kept apart when the room hears of the unblocking %s',
  async (pace) => {
    expect(await changeTwice('unblock', pace)).toBe(true);
  }
);
