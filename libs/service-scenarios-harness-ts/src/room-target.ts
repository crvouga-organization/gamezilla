import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import type { Observation } from '@pkgs/deterministic-scenario-shared-ts/features';
import type { SystemInvariant } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type {
  FaultSpec,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import type { SystemCore } from '@pkgs/harness-root-shared-ts/registry';
import { resolveActions } from '@pkgs/harness-root-shared-ts/registry';
import {
  CONNECTION_FAULTS,
  observeConnections,
} from '@pkgs/room-root-harness-ts/connection-faults';
import { EFFECTIVE_ACTIONS } from '@pkgs/room-root-harness-ts/effective-actions';
import {
  readMatchStatus,
  readOwner,
  readTally,
  readTurnedAway,
} from '@pkgs/room-root-harness-ts/game-room';
import type { RoomHarness } from '@pkgs/room-root-harness-ts/harness';
import { inSync } from '@pkgs/room-root-harness-ts/observations';
import { recoverAll } from '@pkgs/room-root-harness-ts/room-actions';
import { exampleSystem } from '@pkgs/room-root-harness-ts/system';
import { hostileClient } from './hostile-client';

const SOURCES = [
  'pkgs/room-root-shared-ts',
  'pkgs/room-root-server-ts',
  'pkgs/room-root-client-ts',
  'pkgs/room-adapter-memory-shared-ts',
  'pkgs/room-root-harness-ts',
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
    basis: 'pkgs/room-root-shared-ts/src/tiger-invariants.ts',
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
    basis: 'pkgs/room-root-shared-ts/src/tiger-invariants.ts',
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
    basis: 'specs/room/tally.feature',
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
    basis: 'pkgs/room-root-shared-ts/src/tiger-invariants.ts',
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
    basis: 'pkgs/room-root-shared-ts/src/tiger-invariants.ts',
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
    basis: 'specs/room/tally.feature',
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
    basis: 'pkgs/room-root-harness-ts/src/game-room.ts',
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
    basis: 'pkgs/room-root-harness-ts/src/expect-in-sync.ts',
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

const CONNECTION_ACTIONS = EFFECTIVE_ACTIONS.filter(
  ({ name }) => name !== 'malformedMessages'
);

const REPLACED = new Set([
  'malformedMessages',
  ...CONNECTION_ACTIONS.map(({ name }) => name),
]);

export function roomTarget(
  id: string,
  system: SystemCore<RoomHarness, unknown>
): ScenarioTarget {
  return systemTarget<RoomHarness>({
    id,
    title: 'Shared rooms: one ordered log, many unreliable clients',
    domain: 'realtime',
    sources: SOURCES,
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Sockets are in-memory endpoints that keep order and fall silent after a loss; storage is synchronous memory, so real back-pressure and disk latency are left out.',
    system,
    actions: [
      ...resolveActions(system, undefined).filter(
        ({ name }) => !REPLACED.has(name)
      ),
      ...CONNECTION_ACTIONS,
      hostileClient,
    ],
    overlapping: ['domain'],
    faults: FAULTS,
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
  });
}

export const ROOM_TARGET = roomTarget('services/room', exampleSystem);
