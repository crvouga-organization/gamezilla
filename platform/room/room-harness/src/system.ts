import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioSetup } from '@platform/deterministic-scenario-shared/scenario';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import {
  combineFaults,
  type SystemDefinition,
  type SystemInvariant,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { defineProperty } from '@platform/test-runtime-shared/define-property';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { RoomArgs } from './args';
import { ROOM_ARGS, ROOM_DRAW } from './args';
import type { BootRoomOpts } from './boot';
import {
  bootRoomHarness,
  ROOM_LIBRARY_PROPERTIES,
  roomSystemCatalog,
} from './boot';
import { stopAsRoomChangeCounts } from './commit-recovery';
import {
  CONNECTION_FAULTS,
  DEVICE_INJECTIONS,
  observeConnections,
  watchConnectionFaults,
  watchRoomInjections,
} from './connection-faults';
import { exampleApp } from './example-app-app';
import {
  readMatchStatus,
  readOwner,
  readTally,
  readTurnedAway,
} from './game-room';
import type { RoomHarness } from './harness';
import { hostileClient, hostileFrames } from './hostile-client';
import { inSync, serverCrashed } from './observations';
import { recoverAll } from './room-actions';
import type { RoomApp } from './scenario-app';

const SOURCES = [
  'platform/room/room-shared',
  'platform/room/room-server',
  'platform/room/room-client',
  'platform/room/room-adapter-memory-shared',
  'platform/room/room-harness',
] as const;

const STEP = {
  timing: 'step',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

const INVARIANTS: readonly SystemInvariant<RoomHarness>[] = [
  {
    ...STEP,
    id: 'room.log-is-contiguous',
    property: 'invariants',
    match: 'log-seq-contiguity',
    contract: 'Committed events are numbered 1, 2, 3… with no gap or repeat.',
    domain: 'realtime',
    guarantee: 'transaction',
    scope: 'the durable event log of one room',
    severity: 'critical',
    evidence: 'the sequence number that was expected and the one found',
    basis: 'platform/room/room-harness/src/tiger-invariants.ts',
  },
  {
    ...STEP,
    id: 'room.commands-commit-once',
    property: 'invariants',
    match: 'command-id-dedup-stable',
    contract:
      'A command that was acknowledged keeps the one outcome it was given, however often it is sent again.',
    domain: 'multiplayer',
    guarantee: 'transaction',
    scope: 'the deduplication table and the event log of one room',
    severity: 'critical',
    evidence: 'the command id and the log entry that differs',
    basis: 'platform/room/room-harness/src/tiger-invariants.ts',
  },
  {
    ...STEP,
    id: 'room.every-event-has-one-command',
    contract:
      'Every committed event was written by exactly one command, and no command wrote twice.',
    domain: 'multiplayer',
    guarantee: 'transaction',
    scope: 'the deduplication table and the event log of one room',
    severity: 'critical',
    evidence: 'the events in the log and the events its commands account for',
    basis: 'platform/room/specs/tally.feature',
    check: ({ surface: { kit } }) => {
      const { entries, dedup } = kit.storage.exportTopic(kit.topic) ?? {};
      const claimed = Object.values(dedup ?? {}).flatMap((outcome) =>
        outcome.kind === 'committed'
          ? outcome.entries.map(({ seq }) => seq)
          : []
      );
      const written = (entries ?? []).map(({ seq }) => seq);
      if (claimed.sort((a, b) => a - b).join() !== written.join())
        throw new BrokenContract(
          'the log and its commands disagree',
          `the log holds ${String(written.length)} events, its commands wrote ${String(claimed.length)}`
        );
    },
  },
  {
    ...STEP,
    id: 'room.unsent-commands-are-durable',
    property: 'invariants',
    match: 'durable-queue-matches-memory',
    contract:
      'Every command a client still has to deliver is also in its durable queue, in the same order.',
    domain: 'persistence',
    guarantee: 'transaction',
    scope: 'the memory and storage of each running client',
    severity: 'high',
    evidence: 'the ids queued in storage and in memory',
    basis: 'platform/room/room-harness/src/tiger-invariants.ts',
  },
  {
    ...STEP,
    id: 'room.state-is-its-log',
    property: 'invariants',
    contract: 'The live room state equals the state its event log rebuilds.',
    domain: 'persistence',
    guarantee: 'safety',
    scope: 'the server state and the event log of one room',
    severity: 'critical',
    evidence: 'the hash of the live state and of the rebuilt state',
    basis: 'platform/room/room-harness/src/tiger-invariants.ts',
  },
  {
    ...STEP,
    id: 'room.quiet-clients-agree',
    property: 'staysInSync',
    contract:
      'On a healthy, quiet network every connected client shows the server state.',
    domain: 'realtime',
    guarantee: 'quiescent',
    scope: 'every connected client, once nothing is in flight',
    severity: 'high',
    evidence: 'three quiet checkpoints in a row with a diverged client',
    basis: 'platform/room/specs/tally.feature',
  },
  {
    ...STEP,
    id: 'room.owner-never-moves',
    property: 'ownerStable',
    contract: 'The first owner of a room stays its owner.',
    domain: 'multiplayer',
    guarantee: 'safety',
    scope: 'the committed state of one room',
    severity: 'high',
    evidence: 'the owner before and after',
    basis: 'platform/room/room-harness/src/game-room.ts',
  },
  {
    id: 'room.recovers-to-agreement',
    timing: 'settled',
    needs: ['virtualTime', 'partition'],
    trust: 'proven',
    contract:
      'Once every fault is lifted and every device is back, all clients reach the server state within 5 virtual seconds.',
    domain: 'recovery',
    guarantee: 'recovery',
    scope: 'every client and the server after recovery',
    severity: 'high',
    evidence: 'the last value polled while waiting for agreement',
    basis: 'platform/room/room-harness/src/expect-in-sync.ts',
    check: async ({ run }) => {
      await run.until(inSync);
    },
  },
];

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  ...CONNECTION_FAULTS,
  crash: {
    fault: 'process-restart',
    boundary: 'client process',
    level: 'harsh',
    contract: 'A tab can be closed without warning.',
  },
  armCrashAt: {
    fault: 'process-restart',
    boundary: 'client process, right after a protocol message',
    level: 'extreme',
    contract: 'A tab can close between receiving a message and acting on it.',
  },
  clearLocalData: {
    fault: 'memory-loss',
    boundary: 'client storage',
    level: 'extreme',
    contract: 'A browser can evict site storage.',
  },
  stopAsRoomChangeCounts: {
    fault: 'partial-completion',
    boundary: 'room process after durable commit',
    level: 'extreme',
    contract:
      'The room can stop after recording a command and before confirming it to its maker.',
  },
  hostileClient: {
    fault: 'stale-response',
    boundary: 'server inbox',
    level: 'extreme',
    contract:
      'An outdated or hostile client can send anything over its own socket.',
  },
};

function waitingCommands(room: RoomHarness): number {
  return [...room.clients.values()].reduce(
    (total, client) =>
      total + (client.room()?.diagnostics.pendingIds().length ?? 0),
    0
  );
}

function observeRoom(room: RoomHarness): Observation {
  const state = room.kit.server.getCommittedState();
  const clients = [...room.clients.values()];
  return {
    ...observeConnections(room),
    behind: clients.filter((client) => !client.isSynced()).length,
    waiting: waitingCommands(room),
    match: readMatchStatus(state),
    owned: readOwner(state) !== null,
    turnedAway: readTurnedAway(state).length,
    tally: readTally(state),
  };
}

const HEARTBEAT_NOTICES_MS = 40_000;

const ownerStable = defineProperty<RoomHarness, { owner: string | null }>({
  name: 'ownerStable',
  setup: () => ({ owner: null }),
  check: async (s, model) => {
    if (serverCrashed(s)) return model;
    const owner = readOwner(await s.kit.serverSnapshot());
    if (model.owner !== null && owner !== model.owner) {
      throw new BrokenContract(
        'owner moved',
        `from ${model.owner} to ${String(owner)}`
      );
    }
    return { owner: owner ?? model.owner };
  },
});

export type RoomVariant = {
  readonly name: string;
  readonly app: RoomApp;
  readonly open?: () => BootRoomOpts;
};

const roomEnabled: NonNullable<SystemDefinition<RoomHarness>['enabled']> = (
  { kit },
  { action, args: [op] }
) => {
  if (
    action !== 'domain' ||
    typeof op !== 'object' ||
    op === null ||
    !('clientId' in op)
  )
    return true;
  return (
    typeof op['clientId'] === 'string' &&
    kit.clients.get(op['clientId'])?.isCrashed() === false
  );
};

export function roomDefinition(
  id: string,
  { name, app, open }: RoomVariant
): SystemDefinition<RoomHarness> {
  const catalog = roomSystemCatalog();
  const system = defineSystem<RoomHarness, RoomArgs>({
    name,
    args: ROOM_ARGS,
    sample: ROOM_DRAW,
    create: (session, args) => bootRoomHarness(session, app, args, open?.()),
    ...catalog,
    actions: [
      ...catalog.actions.filter(({ name }) => name !== 'malformedMessages'),
      hostileClient,
      stopAsRoomChangeCounts,
    ],
    properties: [...ROOM_LIBRARY_PROPERTIES, ownerStable],
  });
  return {
    id,
    title: 'Shared rooms: one ordered log, many unreliable clients',
    domain: 'realtime',
    sources: SOURCES,
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Sockets are in-memory endpoints that keep order and fall silent after a loss; storage is synchronous memory, so real back-pressure and disk latency are left out.',
    system,
    overlapping: ['domain'],
    faults: FAULTS,
    enabled: roomEnabled,
    watchFaults: combineFaults<RoomHarness>(
      watchConnectionFaults,
      watchRoomInjections<RoomHarness>({
        ...DEVICE_INJECTIONS,
        hostileClient: hostileFrames,
      })
    ),
    invariants: INVARIANTS,
    networks: {
      ordinary: [
        {
          latencyMeanMs: 20,
          latencyJitterMs: 15,
          dropProbability: 0,
          duplicateProbability: 0,
          reorderWindowMs: 0,
          partitionProbability: 0,
          healProbability: 0,
        },
      ],
    },
    observe: observeRoom,
    settle: async ({ run }) => {
      await run.apply(recoverAll);
    },
    elapse: { minMs: 1, maxMs: HEARTBEAT_NOTICES_MS },
    maxSteps: 30,
  };
}

export const ROOM = roomDefinition('services/room', {
  name: 'room.example-app',
  app: exampleApp,
});
export const ROOM_TARGET = systemTarget(ROOM);

export function roomSetup(testId: string): ScenarioSetup {
  return exampleSetup(testId, ROOM_ARGS);
}
