import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type {
  MutationCtx,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { openConformanceDb } from '@product/permissions-shared/world';
import { createInProcessRoomNode } from '@product/space-server-harness/in-process-room-node';
import { SPACE_TABLES } from '@product/space-server-harness/space-tables';
import { spaceRoomGrants } from '@product/spaces-server/space-room-grants';
import { registerSpaceWithdrawal } from '@product/spaces-server/space-withdrawal-consumer';
import { SPACES_PRIVACY } from '@product/spaces-shared/account-privacy';
import { joinSpaceMutation } from '@product/spaces-shared/join-space-mutation';
import { leaveSpaceMutation } from '@product/spaces-shared/leave-space-mutation';
import { removeSpaceUserMutation } from '@product/spaces-shared/remove-space-user-mutation';
import { MemberLeft } from '@product/spaces-shared/space-log-messages';
import { spaceSeatMemberIds } from '@product/spaces-shared/space-members-messages';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';

const SPACE = 'f724f291-a735-477a-b014-e07c4d070f8c';
const HOST = 'bd77dc60-49af-491b-91d4-21e8856ca939';
const GUEST = '0b6f1f52-52f4-4c43-9d55-0d4d4a6d8a57';
const TOPIC = `space:${SPACE}`;
const UNTIL_EVERYTHING_IS_RETRIED_MS = 10_000;

const accountDevices = defineTable({
  domain: 'auth',
  name: 'auth_account_devices',
  columns: { user_id: 'text', device_id: 'text' },
});

type CallUnderWay = {
  readonly sent: () => void;
  readonly arrives: Promise<void>;
};

function unreliable(rooms: RoomServicePort) {
  let reachable = true;
  let slow: CallUnderWay | null = null;
  const guarded =
    <Args extends readonly unknown[], Answer>(
      call: (...args: Args) => Promise<Answer>
    ) =>
    async (...args: Args): Promise<Answer> => {
      if (!reachable) throw new Error('the room cannot be reached');
      const underWay = slow;
      slow = null;
      underWay?.sent();
      await underWay?.arrives;
      return call(...args);
    };
  return {
    rooms: {
      ...rooms,
      send: guarded(rooms.send),
      sendAndDisconnect: guarded(rooms.sendAndDisconnect),
    },
    reach: (now: boolean) => {
      reachable = now;
    },
    slowNextCall: () => {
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
  const createId = () => `order-${String(++ids).padStart(4, '0')}`;
  const db = await openConformanceDb([...SPACE_TABLES, accountDevices]);
  await reconcileOutbox(db);
  const node = createInProcessRoomNode(
    { clock, timers, createId, seed: 1n, random: () => 0.5 },
    {
      games: [],
      gateway: {
        roomGrants: ({ topic, actor }) =>
          spaceRoomGrants({ db, topic, actor, nowMs: clock.now() }),
      },
    }
  );
  const { rooms, reach, slowNextCall } = unreliable(node.services);
  const registry = new OutboxConsumerRegistry();
  registerSpaceWithdrawal(registry, rooms);
  const drain = () => drainOutbox({ db, clock, createId, registry });
  const envFor = (actorId: string): MutationEnv => ({
    actorId,
    deviceId: actorId,
    accountId: null,
    isAnon: true,
    now: () => new Date(clock.now()),
    serverNow: () => new Date(clock.now()),
    createId,
  });
  return {
    db,
    node,
    reach,
    slowNextCall,
    as: async (actor: string, run: (ctx: MutationCtx) => Promise<unknown>) => {
      await db.transaction(async (raw) => {
        const env = envFor(actor);
        const { tx } = wrapMutationDb(raw, env);
        await run({ tx, env });
      });
      await drain();
    },
    settle: async () => {
      clock.advance(UNTIL_EVERYTHING_IS_RETRIED_MS);
      await drain();
    },
  };
}

async function openSpace() {
  const { db, node, as, ...server } = await openServer();
  const args = { spaceId: SPACE };
  await as(HOST, (ctx) => startSpaceMutation.run(ctx, args));
  return {
    ...server,
    join: () => as(GUEST, (ctx) => joinSpaceMutation.run(ctx, args)),
    leave: () => as(GUEST, (ctx) => leaveSpaceMutation.run(ctx, args)),
    remove: () =>
      as(HOST, (ctx) =>
        removeSpaceUserMutation.run(ctx, { ...args, userId: GUEST })
      ),
    stop: () => as(HOST, (ctx) => leaveSpaceMutation.run(ctx, args)),
    deleteAccount: () => as(GUEST, (ctx) => SPACES_PRIVACY.withdraw(ctx)),
    seated: async () => spaceSeatMemberIds(await node.services.read(TOPIC)),
    departuresTold: () =>
      (node.exportTopic(TOPIC)?.entries ?? []).filter(({ event }) =>
        MemberLeft.is(event)
      ).length,
    close: async () => {
      node.dispose();
      await db.disconnect();
    },
  };
}

type OpenSpace = Awaited<ReturnType<typeof openSpace>>;

const CHANGES_OF_MIND: readonly {
  readonly name: string;
  readonly before: (space: OpenSpace) => Promise<void>;
  readonly older: (space: OpenSpace) => Promise<void>;
  readonly newer: (space: OpenSpace) => Promise<void>;
  readonly seated: readonly string[];
  readonly departuresTold: number;
}[] = [
  {
    name: 'somebody who joined and left stays out',
    before: async () => undefined,
    older: ({ join }) => join(),
    newer: ({ leave }) => leave(),
    seated: [HOST],
    departuresTold: 1,
  },
  {
    name: 'somebody who joined and was removed stays out',
    before: async () => undefined,
    older: ({ join }) => join(),
    newer: ({ remove }) => remove(),
    seated: [HOST],
    departuresTold: 1,
  },
  {
    name: 'somebody who left and joined again stays in',
    before: ({ join }) => join(),
    older: ({ leave }) => leave(),
    newer: ({ join }) => join(),
    seated: [GUEST, HOST],
    departuresTold: 0,
  },
  {
    name: 'somebody who was removed and joined again stays in',
    before: ({ join }) => join(),
    older: ({ remove }) => remove(),
    newer: ({ join }) => join(),
    seated: [GUEST, HOST],
    departuresTold: 0,
  },
  {
    name: 'somebody who was removed before they ever joined and then joined stays in',
    before: async () => undefined,
    older: ({ remove }) => remove(),
    newer: ({ join }) => join(),
    seated: [GUEST, HOST],
    departuresTold: 0,
  },
];

async function inSpace(use: (space: OpenSpace) => Promise<void>) {
  const space = await openSpace();
  try {
    await use(space);
  } finally {
    await space.close();
  }
}

test.each(CHANGES_OF_MIND)(
  'a change that reaches the room late does not undo a newer one: $name',
  ({ before, older, newer, seated, departuresTold }) =>
    inSpace(async (space) => {
      await before(space);
      space.reach(false);
      await older(space);
      space.reach(true);
      await newer(space);
      await space.settle();
      expect(await space.seated()).toEqual([...seated].sort());
      expect(space.departuresTold()).toBe(departuresTold);
    })
);

test.each(CHANGES_OF_MIND)(
  'a change that commits while an older one is on its way to the room wins: $name',
  ({ before, older, newer, seated, departuresTold }) =>
    inSpace(async (space) => {
      await before(space);
      const call = space.slowNextCall();
      const delivery = older(space);
      await call.sent;
      await newer(space);
      call.arrive();
      await delivery;
      await space.settle();
      expect(await space.seated()).toEqual([...seated].sort());
      expect(space.departuresTold()).toBe(departuresTold);
    })
);

test('a joining that reaches the room after the space stopped seats nobody', () =>
  inSpace(async (space) => {
    space.reach(false);
    await space.join();
    space.reach(true);
    await space.stop();
    await space.settle();
    expect(await space.seated()).toEqual([]);
  }));

test('a person who deletes their account loses their seat', () =>
  inSpace(async (space) => {
    await space.join();
    expect(await space.seated()).toEqual([GUEST, HOST].sort());
    await space.deleteAccount();
    expect(await space.seated()).toEqual([HOST]);
  }));
