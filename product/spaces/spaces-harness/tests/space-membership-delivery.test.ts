import { expect, test } from 'bun:test';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { createInProcessRoomNode } from '@libs/spaces-harness-ts/in-process-room-node';
import { SPACE_TABLES } from '@libs/spaces-harness-ts/space-decision-world';
import { registerSpaceRestrictions } from '@libs/spaces-server-ts/space-restrictions';
import { spaceRoomGrants } from '@libs/spaces-server-ts/space-room-grants';
import { registerSpaceWithdrawal } from '@libs/spaces-server-ts/space-withdrawal-consumer';
import { spaceUserEntityId } from '@libs/spaces-shared-ts/participation-ids';
import {
  SpaceMembersRoomAttr,
  spaceSeatMemberIds,
} from '@libs/spaces-shared-ts/space-members-messages';
import { ApplySpaceRestrictions } from '@libs/spaces-shared-ts/space-service-command';
import {
  changeSpaceRoomMembership,
  spaceRoomMembershipChanged,
} from '@libs/spaces-shared-ts/space-withdrawal';
import { startSpaceMutation } from '@libs/spaces-shared-ts/start-space-mutation';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createMessageNamespace } from '@pkgs/message-shared-ts/message';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';

const BlockChanged = createMessageNamespace('space-membership-delivery')(
  'block-changed',
  (value): value is { blockerId: string; blockedId: string } =>
    typeof value === 'object' && value !== null
);

const OTHER = '0b6f1f52-52f4-4c43-9d55-0d4d4a6d8a57';

type Pair = readonly [string, string];
type GuestChange = 'joined' | 'left';

function storedChange(
  change: GuestChange,
  seat: {
    readonly spaceId: string;
    readonly guest: string;
    readonly at: string;
  }
) {
  const id = spaceUserEntityId(seat.spaceId, seat.guest);
  return change === 'joined'
    ? sql`
        INSERT INTO spaces_users (
          id, space_id, user_id, created_at, joined, participation_revision, deleted_at
        )
        VALUES (${id}, ${seat.spaceId}, ${seat.guest}, ${seat.at}, ${true}, ${0}, ${null})
      `
    : sql`
        UPDATE spaces_users
        SET deleted_at = ${seat.at}, joined = ${false},
          participation_revision = participation_revision + 1
        WHERE id = ${id}
      `;
}

async function openDeliveryWorld() {
  const spaceId = 'f724f291-a735-477a-b014-e07c4d070f8c';
  const memberId = 'bd77dc60-49af-491b-91d4-21e8856ca939';
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  let ids = 0;
  const createId = () => `delivery-${++ids}`;
  const db = await openConformanceDb(SPACE_TABLES);
  await reconcileOutbox(db);
  const node = createInProcessRoomNode(
    { clock, timers, createId, seed: 1n, random: () => 0.5 },
    {
      games: [],
      gateway: {
        roomGrants: ({ topic, actor }) =>
          spaceRoomGrants({ db, topic, actor, nowMs: clock.now() }) ??
          Promise.resolve([]),
      },
    }
  );
  const env: MutationEnv = {
    actorId: memberId,
    deviceId: memberId,
    accountId: null,
    isAnon: true,
    now: () => new Date(clock.now()),
    serverNow: () => new Date(clock.now()),
    createId,
  };
  await db.transaction(async (raw) => {
    const { tx } = wrapMutationDb(raw, env);
    await startSpaceMutation.run({ tx, env }, { spaceId });
  });
  return {
    spaceId,
    memberId,
    topic: `space:${spaceId}`,
    db,
    node,
    env,
    changeGuest: (guest: string, change: GuestChange) =>
      db.transaction(async (raw) => {
        const { tx } = wrapMutationDb(raw, env);
        const at = env.now().toISOString();
        await tx.run(storedChange(change, { spaceId, guest, at }));
        await changeSpaceRoomMembership({ tx, env }, spaceId, change, guest);
      }),
    drain: (registry: OutboxConsumerRegistry) =>
      drainOutbox({ db, clock, createId, registry }),
    async close() {
      node.dispose();
      await db.disconnect();
    },
  };
}

test('deliveries someone is waiting on write nothing to the database', async () => {
  const world = await openDeliveryWorld();
  try {
    const registry = new OutboxConsumerRegistry();
    registerSpaceWithdrawal(registry, world.node.services);
    registerSpaceRestrictions(registry, world.node.services, {
      changed: BlockChanged,
      blocks: async () => [],
    });
    expect(
      registry
        .all()
        .filter((consumer) => consumer.delivery === undefined)
        .map(({ id, writesNothing }) => ({ id, writesNothing }))
    ).toEqual([
      { id: 'spaces-room-join', writesNothing: true },
      { id: 'spaces-room-membership', writesNothing: true },
      { id: 'spaces-room-restrictions', writesNothing: true },
    ]);
  } finally {
    await world.close();
  }
});

test('founding a space room runs outside a database transaction', async () => {
  const world = await openDeliveryWorld();
  let openTx = 0;
  const openDuringSend: number[] = [];
  const trackedDb: typeof world.db = {
    connect: () => world.db.connect(),
    disconnect: () => world.db.disconnect(),
    query: (query) => world.db.query(query),
    run: (query) => world.db.run(query),
    prepare: (query) => world.db.prepare(query),
    transaction: async (run, mode) => {
      openTx += 1;
      try {
        return await world.db.transaction(run, mode);
      } finally {
        openTx -= 1;
      }
    },
  };
  try {
    const registry = new OutboxConsumerRegistry();
    registerSpaceWithdrawal(registry, {
      ...world.node.services,
      send: (topic, id, command) => {
        openDuringSend.push(openTx);
        return world.node.services.send(topic, id, command);
      },
    });
    expect(registry.get('spaces-room-founding')?.writesNothing).toBe(true);
    const result = await drainOutbox({
      db: trackedDb,
      clock: { now: () => 1_000 },
      createId: world.env.createId,
      registry,
    });
    expect(result.processed).toBe(1);
    expect(openDuringSend).toEqual([0]);
  } finally {
    await world.close();
  }
});

// regression: space-membership-wrong-room-topic
test('membership deliveries update the room devices connect to', async () => {
  const world = await openDeliveryWorld();
  try {
    const registry = new OutboxConsumerRegistry();
    registerSpaceWithdrawal(registry, world.node.services);
    expect((await world.drain(registry)).processed).toBe(1);
    expect(world.node.listTopics()).toEqual([world.topic]);
    expect(
      spaceSeatMemberIds(await world.node.services.read(world.topic))
    ).toEqual([world.memberId]);
  } finally {
    await world.close();
  }
});

// regression: space-founding-counted-as-held-back-change
test('only a new space is founded without anyone waiting on it', async () => {
  const world = await openDeliveryWorld();
  try {
    const registry = new OutboxConsumerRegistry();
    registerSpaceWithdrawal(registry, world.node.services);
    const sent = () =>
      world.db.query(
        sql<{
          type: string;
        }>`SELECT type FROM outbox_events WHERE type LIKE ${'space.membership/%'} ORDER BY type`
      );
    const delivery = async () =>
      (await sent()).map(
        ({ type }) => registry.consumersForType(type)[0]?.delivery ?? 'timed'
      );
    expect(await delivery()).toEqual(['unshared']);

    await world.db.transaction(async (raw) => {
      const { tx } = wrapMutationDb(raw, world.env);
      await startSpaceMutation.run(
        { tx, env: world.env },
        { spaceId: world.spaceId }
      );
    });
    expect(await delivery()).toEqual(['unshared', 'timed']);
  } finally {
    await world.close();
  }
});

async function joinAmong(blocked: (host: string) => readonly Pair[]) {
  const world = await openDeliveryWorld();
  const roomReads: string[] = [];
  const blockLookups: (readonly string[])[] = [];
  const pairsSent: unknown[] = [];
  const { services } = world.node;
  const registry = new OutboxConsumerRegistry();
  registerSpaceWithdrawal(
    registry,
    {
      ...services,
      read: (topic) => {
        roomReads.push(topic);
        return services.read(topic);
      },
      send: (topic, commandId, command) => {
        if (ApplySpaceRestrictions.is(command)) pairsSent.push(command.payload);
        return services.send(topic, commandId, command);
      },
    },
    {
      changed: BlockChanged,
      blocks: async (_tx, people) => {
        blockLookups.push(people);
        return blocked(world.memberId);
      },
    }
  );
  try {
    expect((await world.drain(registry)).processed).toBe(1);
    expect(blockLookups).toEqual([]);

    await world.changeGuest(OTHER, 'joined');
    expect((await world.drain(registry)).processed).toBe(1);
    return {
      everybody: [OTHER, world.memberId],
      roomReads,
      blockLookups,
      pairsSent: pairsSent.length,
      keptApart: SpaceMembersRoomAttr.restrictions.from(
        await services.read(world.topic)
      ),
    };
  } finally {
    await world.close();
  }
}

// regression: space-join-read-its-room-a-second-time
test('a join is passed on to its room without reading the room back', async () => {
  const join = await joinAmong((host) => [[host, OTHER]]);
  expect(join.blockLookups).toEqual([join.everybody, join.everybody]);
  expect(join.pairsSent).toBe(1);
  expect(join.roomReads).toEqual([]);
  expect(join.keptApart).toEqual([[OTHER, join.everybody[1] ?? '']]);
});

test('a join among people without a block asks once and sends the room nothing more', async () => {
  const join = await joinAmong(() => []);
  expect(join.blockLookups).toEqual([join.everybody]);
  expect(join.pairsSent).toBe(0);
  expect(join.roomReads).toEqual([]);
  expect(join.keptApart).toEqual([]);
});

// regression: space-join-queued-behind-a-consumer-that-ignores-joins
test('a guest join reaches its room without queueing behind those awaiting departures', async () => {
  const world = await openDeliveryWorld();
  const guest = OTHER;
  const departures: string[] = [];
  try {
    const registry = new OutboxConsumerRegistry();
    registry.register({
      id: 'chess.match-room-membership',
      on: spaceRoomMembershipChanged,
      handler: async (_ctx, membership) => {
        departures.push(membership.change);
      },
    });
    registerSpaceWithdrawal(registry, world.node.services);
    expect((await world.drain(registry)).processed).toBe(1);

    await world.changeGuest(guest, 'joined');
    expect((await world.drain(registry)).processed).toBe(1);
    expect(departures).toEqual([]);
    expect(
      spaceSeatMemberIds(await world.node.services.read(world.topic))
    ).toContain(guest);

    await world.changeGuest(guest, 'left');
    expect((await world.drain(registry)).processed).toBe(2);
    expect(departures).toEqual(['left']);
    expect(
      spaceSeatMemberIds(await world.node.services.read(world.topic))
    ).not.toContain(guest);
  } finally {
    await world.close();
  }
});

// regression: space-departure-called-its-room-twice
test('a departure reaches its room in one call', async () => {
  const world = await openDeliveryWorld();
  const guest = OTHER;
  const calls: string[] = [];
  try {
    const registry = new OutboxConsumerRegistry();
    registerSpaceWithdrawal(registry, {
      ...world.node.services,
      send: (topic, id, payload) => {
        calls.push('send');
        return world.node.services.send(topic, id, payload);
      },
      disconnect: (topic, identity) => {
        calls.push('disconnect');
        return world.node.services.disconnect(topic, identity);
      },
      sendAndDisconnect: (topic, id, payload, identity) => {
        calls.push(`send and disconnect ${identity}`);
        return world.node.services.sendAndDisconnect(
          topic,
          id,
          payload,
          identity
        );
      },
    });
    await world.drain(registry);
    await world.changeGuest(guest, 'joined');
    await world.drain(registry);
    calls.length = 0;

    await world.changeGuest(guest, 'left');
    expect((await world.drain(registry)).processed).toBe(1);
    expect(calls).toEqual([`send and disconnect ${guest}`]);
    expect(
      spaceSeatMemberIds(await world.node.services.read(world.topic))
    ).not.toContain(guest);
  } finally {
    await world.close();
  }
});
