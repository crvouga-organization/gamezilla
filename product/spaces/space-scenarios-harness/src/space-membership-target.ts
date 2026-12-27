import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Gen } from '@platform/test-runtime-shared/gen';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { CounterRoomAttr } from '@product/spaces-shared/counter';
import { oneOf } from './one-of';
import { AT_THE_SAME_TIME, SPACE_ACTIONS } from './space-actions';
import {
  acceptsWait,
  FAULT_ACTIONS,
  SPACE_FAULTS,
  watchSpaceFaults,
} from './space-faults';
import { SPACE_INVARIANTS } from './space-invariants';
import { roomState } from './space-look';
import { GUESTS } from './space-people';
import { gameIn } from './space-play';
import type { SpaceArgs, SpaceParts, SpaceWorld } from './space-world';
import { look, openSpaceWorld, PRODUCTION_PARTS } from './space-world';

const SPACE_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime({ startTime: 1_700_000_000_000 }),
});

const OPENED_AT_ONCE: SpaceArgs = {
  guests: [],
  foundingWaits: false,
  firstRoundInMs: 30_000,
};

const guestsAtFirst = oneOf([0, 1, GUESTS.length]);
const foundingWaits = oneOf([true, false]);
const firstRoundInMs = oneOf([5_000, 30_000, 55_000]);

const anySpace: Gen<SpaceArgs> = (rng) => ({
  guests: GUESTS.slice(0, guestsAtFirst(rng)),
  foundingWaits: foundingWaits(rng),
  firstRoundInMs: firstRoundInMs(rng),
});

async function observeSpace(world: SpaceWorld): Promise<Observation> {
  const now = await look(world);
  const state = roomState(world);
  const { record, calls, server, door } = world;
  return {
    bob: record.placeOf('bob'),
    carol: record.placeOf('carol'),
    undelivered: Math.min(3, now.undelivered.size),
    onTheWay: Math.min(2, calls.late()),
    trouble: calls.isClosed() ? 'unreachable' : calls.expected(),
    workerStops: server.willStop(),
    connecting: door.onTheWay(),
    seated: now.seated.length,
    members: now.connectedAsMembers.length,
    visitors: now.connected.length - now.connectedAsMembers.length,
    game: gameIn(state)?.status ?? 'none',
    stopped: now.stopped,
    count: Math.min(3, CounterRoomAttr.count.from(state)),
  };
}

const MINUTE_MS = 60_000;
const LONGEST_RECOVERY_MINUTES = 75;
const RECONNECTED_AFTER_MS = 1_000;

async function recover({
  run,
  surface: world,
}: ScenarioProbe<SpaceWorld>): Promise<void> {
  const { calls, server, door } = world;
  calls.calm();
  server.calm();
  door.calm();
  for (let minute = 0; minute < LONGEST_RECOVERY_MINUTES; minute += 1) {
    const { undelivered } = await look(world);
    if (undelivered.size === 0 && calls.late() + door.onTheWay() === 0) break;
    await run.advanceTime(MINUTE_MS);
  }
  await run.advanceTime(RECONNECTED_AFTER_MS);
  await look(world);
}

export function spaceMembershipTarget(
  parts: SpaceParts = PRODUCTION_PARTS
): ScenarioTarget {
  return systemTarget<SpaceWorld>({
    id: 'services/space-membership',
    title: 'Space membership: from the database through the outbox to the room',
    domain: 'spaces',
    sources: [
      'product/spaces/spaces-shared',
      'product/spaces/spaces-server',
      'product/permissions/permissions-shared',
      'product/play/game-session-shared',
      'platform/outbox/outbox-shared',
      'platform/room/room-server',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Production changes, tables, outbox and consumer run on an in-memory database, and the production room on in-memory storage. Calls to the room, workers and phones are simulated: one phone per person, whose connection can take long to open but never stalls afterwards.',
    system: defineSystem<SpaceWorld, SpaceArgs>({
      name: 'space.membership',
      args: OPENED_AT_ONCE,
      sample: () => anySpace,
      runtimes: [SPACE_RUNTIME],
      create: (session, args) => openSpaceWorld(session, args, parts),
      actions: [...SPACE_ACTIONS, ...FAULT_ACTIONS],
    }),
    overlapping: AT_THE_SAME_TIME,
    faults: SPACE_FAULTS,
    watchFaults: watchSpaceFaults,
    invariants: SPACE_INVARIANTS,
    accepts: acceptsWait,
    observe: observeSpace,
    settle: recover,
    elapse: { minMs: 1, maxMs: 90_000 },
    maxSteps: 30,
  });
}

export const SPACE_MEMBERSHIP_TARGET = spaceMembershipTarget();
