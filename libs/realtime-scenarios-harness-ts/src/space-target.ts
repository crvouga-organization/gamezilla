import { CounterRoomAttr } from '@libs/spaces-shared-ts/counter';
import { GamesRoomAttr } from '@libs/spaces-shared-ts/games';
import { SpaceDeviceControlAttr } from '@libs/spaces-shared-ts/space-device-control';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { Observation } from '@pkgs/deterministic-scenario-shared-ts/features';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type {
  FaultSpec,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import { ROOM_VIRTUAL_RUNTIME } from '@pkgs/room-root-harness-ts/boot';
import {
  CONNECTION_FAULTS,
  FAR_AWAY,
  observeConnections,
} from '@pkgs/room-root-harness-ts/connection-faults';
import { EFFECTIVE_ACTIONS } from '@pkgs/room-root-harness-ts/effective-actions';
import { invariants } from '@pkgs/room-root-harness-ts/observations';
import { recoverAll } from '@pkgs/room-root-harness-ts/room-actions';
import fc from 'fast-check';
import { devicesInTheSpace, SPACE_ACTIONS } from './space-actions';
import { SPACE_INVARIANTS } from './space-invariants';
import { GUESTS, HOST, SPACE_DEVICES } from './space-people';
import { gameIn } from './space-play';
import type { SpaceArgs, SpaceParts, SpaceWorld } from './space-world';
import {
  deliverMembership,
  openSpaceWorld,
  productionSpaceParts,
  serverState,
} from './space-world';

const CLOCKS_AHEAD_MS = [0, 0, 0, 2_000, 30_000, -2_000, -30_000];
const SESSIONS_MS = [null, null, 15_000];
const ALL_TOGETHER: SpaceArgs = {
  guests: GUESTS,
  devices: 4,
  aheadMs: {},
  sessionMs: null,
};

function arbSpace(): fc.Arbitrary<SpaceArgs> {
  return fc.record({
    guests: fc.subarray([...GUESTS]),
    devices: fc.integer({ min: 2, max: SPACE_DEVICES.length }),
    aheadMs: fc.record(
      Object.fromEntries(
        SPACE_DEVICES.map(({ id }) => [id, fc.constantFrom(...CLOCKS_AHEAD_MS)])
      )
    ),
    sessionMs: fc.constantFrom(...SESSIONS_MS),
  });
}

const NOT_ABOUT_SPACES = new Set(['addSpectator', 'malformedMessages']);
const CONNECTION_ACTIONS = EFFECTIVE_ACTIONS.filter(
  ({ name }) => !NOT_ABOUT_SPACES.has(name)
);

export function spaceSystemOf(
  name: string,
  partsFor: (clock: Clock) => SpaceParts
) {
  return defineSystem<SpaceWorld, SpaceArgs>({
    name,
    args: ALL_TOGETHER,
    sample: () => gen(arbSpace()),
    runtimes: [ROOM_VIRTUAL_RUNTIME],
    create: (session, args) => openSpaceWorld(session, args, partsFor),
    actions: [...SPACE_ACTIONS, ...CONNECTION_ACTIONS, recoverAll],
    properties: [invariants],
  });
}

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  ...CONNECTION_FAULTS,
  redeliverMembership: {
    fault: 'retry',
    boundary: 'outbox to room',
    level: 'ordinary',
    contract: 'The outbox delivers a membership change at least once.',
  },
  crash: {
    fault: 'process-restart',
    boundary: 'device process',
    level: 'harsh',
    contract: 'A tab can be closed without warning.',
  },
  armCrashAt: {
    fault: 'process-restart',
    boundary: 'device process, right after a protocol message',
    level: 'extreme',
    contract: 'A tab can close between receiving a message and acting on it.',
  },
  clearLocalData: {
    fault: 'memory-loss',
    boundary: 'device storage',
    level: 'extreme',
    contract: 'A browser can evict site storage.',
  },
  forgeCommand: {
    fault: 'stale-response',
    boundary: 'room inbox',
    level: 'harsh',
    contract:
      'An outdated or hostile device can send any command over its own socket.',
  },
};

function controllerOf(world: SpaceWorld, person: string): string {
  const { controls } = SpaceDeviceControlAttr;
  return controls.from(serverState(world))[person]?.clientId ?? 'nobody';
}

function observeSpace(world: SpaceWorld): Observation {
  const state = serverState(world);
  const game = gameIn(state);
  return {
    ...observeConnections(world),
    behind: devicesInTheSpace(world).filter(
      (id) => world.kit.clients.get(id)?.isSynced() === false
    ).length,
    people: world.membership.people().length,
    undelivered: world.membership.waiting().length,
    stopped: world.membership.stopped(),
    hostDevice: controllerOf(world, HOST),
    guestDevice: controllerOf(world, 'bob'),
    count: Math.min(3, CounterRoomAttr.count.from(state)),
    selected: GamesRoomAttr.selected.from(state) !== null,
    screen: GamesRoomAttr.screen.from(state),
    game: game?.status ?? 'none',
    moves: game?.moves.length ?? 0,
  };
}

const QUIET_AFTER_RECOVERY_MS = 95_000;

export function spaceTarget(
  partsFor: (clock: Clock) => SpaceParts = productionSpaceParts
): ScenarioTarget {
  return systemTarget<SpaceWorld>({
    id: 'services/space-rooms',
    title: 'Spaces: people, devices and the host in one shared room',
    domain: 'spaces',
    sources: [
      'libs/spaces-shared-ts',
      'libs/spaces-client-ts',
      'libs/spaces-device-shared-ts',
      'libs/permissions-shared-ts',
      'libs/game-session-shared-ts',
      'pkgs/room-root-client-ts',
      'pkgs/room-root-server-ts',
      'pkgs/room-root-harness-ts',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Devices run the production space client, room and authorizer over in-memory sockets that keep order and fall silent after a loss. The database and its outbox are a reference model that delivers each membership change in order.',
    system: spaceSystemOf('space.rooms', partsFor),
    overlapping: [
      'tapCounter',
      'showScreen',
      'takeControl',
      'continueGame',
      'leaveSpace',
      'removePerson',
      'forgeCommand',
    ],
    faults: FAULTS,
    invariants: SPACE_INVARIANTS,
    networks: { ordinary: [FAR_AWAY] },
    observe: observeSpace,
    settle: async ({ run, surface: world }) => {
      world.traffic.someoneActed();
      await run.apply(recoverAll);
      await deliverMembership(world);
      await run.advanceTime(QUIET_AFTER_RECOVERY_MS);
    },
    elapse: { minMs: 1, maxMs: 40_000 },
    maxSteps: 30,
  });
}

export const SPACE_ROOMS_TARGET = spaceTarget();
