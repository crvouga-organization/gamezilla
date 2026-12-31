import { present } from '@platform/assert-shared/present';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { BackgroundWork } from '@platform/test-runtime-shared/background-work';
import { createBackgroundWork } from '@platform/test-runtime-shared/background-work';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import type { Timers } from '@platform/test-runtime-shared/resting-timers';
import { restingTimers } from '@platform/test-runtime-shared/resting-timers';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { spaceGame } from '@product/space-realtime-scenarios-harness/space-game';
import type { RoomServerApp } from '@product/space-server-harness/in-process-room-node';
import { createInProcessRoomNode } from '@product/space-server-harness/in-process-room-node';
import { tellRoomOfAdmittedSeat } from '@product/spaces-server/space-room-admitted';
import { registerSpaceWithdrawal } from '@product/spaces-server/space-withdrawal-consumer';
import type { RoomCalls } from './room-calls';
import { createRoomCalls } from './room-calls';
import type { SpaceChanges } from './space-changes';
import { SPACE_CHANGES } from './space-changes';
import type { SpaceDatabase } from './space-database';
import { openSpaceDatabase } from './space-database';
import type { LookAgain, SpaceDoor } from './space-door';
import { createSpaceDoor } from './space-door';
import type { SpaceLook } from './space-look';
import { lookAt } from './space-look';
import { HOST } from './space-people';
import type { SpacePhones } from './space-phones';
import { createSpacePhones } from './space-phones';
import type { StartedGame } from './space-play';
import type { SpaceRecord } from './space-record';
import { createSpaceRecord } from './space-record';
import type { RoomRights } from './space-rights';
import { roomRights } from './space-rights';
import type { SpaceServer } from './space-server';
import { createSpaceServer } from './space-server';

type RoomAdmitted = ReturnType<typeof tellRoomOfAdmittedSeat>;

export type SpaceArgs = {
  readonly guests: readonly string[];
  readonly foundingWaits: boolean;
  readonly firstRoundInMs: number;
};

export type SpaceParts = {
  readonly changes: SpaceChanges;
  readonly register: (
    registry: OutboxConsumerRegistry,
    rooms: RoomServicePort
  ) => void;
  readonly rights: RoomRights;
  readonly admitted: (rooms: RoomServicePort) => RoomAdmitted;
  readonly lookAgain: LookAgain;
};

export const PRODUCTION_PARTS: SpaceParts = {
  changes: SPACE_CHANGES,
  register: registerSpaceWithdrawal,
  rights: roomRights,
  admitted: tellRoomOfAdmittedSeat,
  lookAgain: (_first, read) => read(),
};

export type SpaceWorld = {
  readonly faults: FaultRecorder;
  restarts: number;
  readonly session: Session;
  readonly db: SpaceDatabase;
  readonly node: RoomServerApp;
  readonly calls: RoomCalls;
  readonly door: SpaceDoor;
  readonly record: SpaceRecord;
  readonly server: SpaceServer;
  readonly phones: SpacePhones;
  readonly changes: SpaceChanges;
  readonly background: BackgroundWork;
  readonly founding: string;
  readonly games: StartedGame[];
  readonly intrusions: string[];
  readonly seen: { last: SpaceLook | null };
};

const MOST_TURNS = 100;

async function comeToRest({ session, calls }: SpaceWorld): Promise<void> {
  for (let turn = 0; turn < MOST_TURNS; turn += 1) {
    await waitQuiescence();
    if (calls.arriving() === 0) return;
    await session.waitForIdle();
  }
  throw new Error('the space does not come to rest');
}

export async function look(world: SpaceWorld): Promise<SpaceLook> {
  await comeToRest(world);
  world.background.complain();
  const now = await lookAt(world);
  world.seen.last = now;
  return now;
}

export function seen(world: SpaceWorld): SpaceLook {
  return present(world.seen.last, 'the last look at the space');
}

function openRooms(args: {
  readonly session: Session;
  readonly timers: Timers;
  readonly db: SpaceDatabase;
  readonly rights: RoomRights;
  readonly admitted: SpaceParts['admitted'];
  readonly door: SpaceDoor;
}) {
  const { session, timers, db, rights, admitted, door } = args;
  const { clock, createId } = session.ports;
  const node: RoomServerApp = createInProcessRoomNode(
    { clock, timers, createId, seed: 1n, random: () => 0.5 },
    {
      games: [spaceGame],
      gateway: {
        roomGrants: ({ topic, actor }) =>
          door.rightsOf(actor.memberId, () =>
            rights({ db, topic, actor, nowMs: clock.now() })
          ),
        roomAdmitted: ({ topic, actor, grants }) =>
          admitted(node.services)({
            db,
            topic,
            actor,
            grants,
            nowMs: clock.now(),
          }),
      },
    }
  );
  session.onDispose(() => node.dispose());
  return node;
}

async function openServices(session: Session, parts: SpaceParts) {
  const { clock } = session.ports;
  const timers = restingTimers(session);
  const db = await openSpaceDatabase(session);
  const record = createSpaceRecord();
  const faults = createFaultRecorder();
  const door = createSpaceDoor({
    timers,
    record,
    faults,
    lookAgain: parts.lookAgain,
  });
  const node = openRooms({
    session,
    timers,
    db,
    rights: parts.rights,
    admitted: parts.admitted,
    door,
  });
  const calls = createRoomCalls({
    rooms: node.services,
    clock,
    timers,
    faults,
  });
  const registry = new OutboxConsumerRegistry();
  parts.register(registry, calls.rooms);
  const background = createBackgroundWork();
  const server = createSpaceServer({
    faults,
    session,
    timers,
    db,
    registry,
    record,
    background,
  });
  return {
    faults,
    session,
    db,
    node,
    calls,
    door,
    record,
    server,
    background,
    timers,
  };
}

export async function openSpaceWorld(
  session: Session,
  { guests, foundingWaits, firstRoundInMs }: SpaceArgs,
  parts: SpaceParts
): Promise<SpaceWorld> {
  const { timers, ...services } = await openServices(session, parts);
  const { server, node, door, background } = services;
  if (foundingWaits) server.stopAfterSaving();
  const founding = await server.save(HOST, [
    { person: HOST, deed: 'joined', run: parts.changes.start },
  ]);
  server.startRounds(firstRoundInMs);
  const phones = createSpacePhones({ session, timers, node, door, background });
  phones.reopen(HOST);
  for (const person of guests) {
    await server.save(person, [
      { person, deed: 'joined', run: parts.changes.join },
    ]);
    phones.reopen(person);
  }
  return {
    ...services,
    restarts: 0,
    phones,
    changes: parts.changes,
    founding,
    games: [],
    intrusions: [],
    seen: { last: null },
  };
}
