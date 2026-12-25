import { CounterRoomAttr } from '@libs/spaces-shared-ts/counter';
import type { Observation } from '@pkgs/deterministic-scenario-shared-ts/features';
import type { ScenarioProbe } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import type { Gen } from '@pkgs/harness-root-shared-ts/gen';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import { oneOf } from './one-of';
import { AT_THE_SAME_TIME, SPACE_ACTIONS } from './space-actions';
import { acceptsWait, FAULT_ACTIONS, SPACE_FAULTS } from './space-faults';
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
      'libs/spaces-shared-ts',
      'libs/spaces-server-ts',
      'libs/permissions-shared-ts',
      'libs/game-session-shared-ts',
      'pkgs/outbox-shared-ts',
      'pkgs/room-root-server-ts',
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
    invariants: SPACE_INVARIANTS,
    accepts: acceptsWait,
    observe: observeSpace,
    settle: recover,
    elapse: { minMs: 1, maxMs: 90_000 },
    maxSteps: 30,
  });
}

export const SPACE_MEMBERSHIP_TARGET = spaceMembershipTarget();
