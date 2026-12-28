import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioSetup } from '@platform/deterministic-scenario-shared/scenario';
import type {
  SystemDefinition,
  SystemInvariant,
} from '@platform/deterministic-scenario-shared/system-definition';
import { combineFaults } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { observeTroubles } from './device-actions';
import { watchDeviceFaults } from './device-faults';
import { devicesBehind, RECOVERY, settleSync } from './device-recovery';
import type { SyncParts } from './example-app-system';
import { syncSystem } from './example-app-system';
import { liveNotes } from './reads';
import { clientIds, queuedEdits } from './sync-observations';
import { isSyncStep } from './sync-step';
import type { SyncWorld, WriteRule } from './sync-writes';
import { judgeWrites } from './sync-writes';
import { serverAppliedMarkers } from './write-ledger';

const SPECS = 'platform/sync-engine/specs';
const TIGER = 'platform/sync-engine/sync-engine-shared/src/tiger-invariants.ts';
const PROOFS =
  'platform/sync-engine/sync-engine-harness/formal/lean/manifest.json';

const STEP = {
  timing: 'step',
  domain: 'persistence',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

function aboutWrites(
  rule: WriteRule,
  declared: Pick<
    SystemInvariant<SyncWorld>,
    'id' | 'contract' | 'scope' | 'evidence' | 'basis'
  >
): SystemInvariant<SyncWorld> {
  return {
    ...STEP,
    ...declared,
    guarantee: 'transaction',
    severity: 'critical',
    check: async (probe) => {
      if (probe.surface.record.seen !== probe.timeline.length)
        await judgeWrites(probe);
      const evidence = probe.surface.record.broken.get(rule);
      if (evidence !== undefined)
        throw new BrokenContract(declared.contract, evidence);
    },
  };
}

const FRAMEWORK: readonly SystemInvariant<SyncWorld>[] = [
  {
    ...STEP,
    id: 'sync.queued-writes-have-their-own-number',
    property: 'invariants',
    match: 'seq-monotonicity',
    contract:
      'Every write a device still has to send has a whole, positive number that no other write of that device has.',
    guarantee: 'transaction',
    scope: 'the queue of every running device',
    severity: 'high',
    evidence: 'the device and the number',
    basis: TIGER,
  },
  {
    ...STEP,
    id: 'sync.refused-write-leaves-the-queue',
    property: 'invariants',
    match: 'permanent-vs-transient-verdicts',
    contract: 'A write that was refused for good is not sent again.',
    guarantee: 'transaction',
    scope: 'the queue and the refusals of every running device',
    severity: 'high',
    evidence: 'the write that is both refused and queued',
    basis: TIGER,
  },
  {
    ...STEP,
    id: 'sync.applied-pushes-only-move-forward',
    property: 'invariants',
    match: 'push-seq-monotonic-per-topic',
    contract:
      'A device never goes back to an earlier push of a topic than the one it applied.',
    guarantee: 'safety',
    scope: 'the last push applied, per topic and device',
    severity: 'high',
    evidence: 'the topic, the earlier and the later number',
    basis: TIGER,
  },
  {
    ...STEP,
    id: 'sync.snapshots-only-move-forward',
    property: 'invariants',
    match: 'checkpoint-monotonic-per-scope',
    contract:
      'A device never replaces a snapshot by an older one of the same query.',
    guarantee: 'safety',
    scope: 'the last snapshot applied, per query and device',
    severity: 'high',
    evidence: 'the query, the earlier and the later checkpoint',
    basis: TIGER,
  },
];

const WRITES: readonly SystemInvariant<SyncWorld>[] = [
  aboutWrites('kept', {
    id: 'sync.saved-write-is-never-lost',
    contract:
      'A write that was saved on a device stays queued there until the server has decided about it.',
    scope:
      'every saved write, except on devices whose sign-in ended or whose storage was deleted',
    evidence: 'the device and the write that is gone',
    basis: PROOFS,
  }),
  aboutWrites('counts-once', {
    id: 'sync.write-counts-once',
    contract:
      'A write changes the server at most once, however often it is sent.',
    scope: 'every saved write',
    evidence: 'the write and how often its text is on the server',
    basis: `${SPECS}/notes-saved-once.feature`,
  }),
  aboutWrites('verdict-is-final', {
    id: 'sync.verdict-is-final',
    contract:
      'The server never changes its decision about a write, and a refused write leaves no trace.',
    scope: 'every saved write',
    evidence: 'the write, the earlier and the later decision',
    basis: PROOFS,
  }),
  aboutWrites('shown-while-waiting', {
    id: 'sync.waiting-write-stays-visible',
    contract:
      'A device shows what was written on it for as long as the write waits there to be sent.',
    scope:
      'every waiting write, except on devices whose sign-in ended or whose storage was deleted or damaged',
    evidence: 'the device, the note as it is shown and the missing text',
    basis: `${SPECS}/notes-offline.feature`,
  }),
  {
    ...aboutWrites('never-goes-back', {
      id: 'sync.shown-text-never-goes-back',
      contract:
        'A note never goes back to what it said before, however late, repeated or lost the news about it is.',
      scope:
        'every text a device showed and the server still holds, except on devices whose storage was deleted, cleared or damaged since then',
      evidence: 'the device, the note as it is shown and the text that is gone',
      basis: `${SPECS}/note-writing.feature`,
    }),
    guarantee: 'safety',
    severity: 'high',
  },
];

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  offline: {
    fault: 'disconnect',
    boundary: 'device network',
    level: 'ordinary',
    contract: 'A device can lose its network at any time, and knows it.',
  },
  disconnect: {
    fault: 'disconnect',
    boundary: 'device to server',
    level: 'ordinary',
    contract: 'An app can close its connections at any time.',
  },
  partition: {
    fault: 'partition',
    boundary: 'device to server, over HTTP',
    level: 'ordinary',
    contract: 'Requests can fail for a while without the device being told.',
  },
  pauseNetwork: {
    fault: 'latency',
    boundary: 'device to server and device to push service',
    level: 'ordinary',
    contract:
      'Requests and pushes can hang, and arrive in their order once the network moves again.',
  },
  freeze: {
    fault: 'timeout',
    boundary: 'device to server, over HTTP',
    level: 'ordinary',
    contract: 'Requests can hang until the device stops waiting for them.',
  },
  setFaults: {
    fault: 'failed-request',
    boundary: 'device to server, over HTTP',
    level: 'harsh',
    contract:
      'Any request or answer can get lost, or arrive after a later one.',
  },
  armHttpFault: {
    fault: 'partial-completion',
    boundary: 'device to server, over HTTP',
    level: 'harsh',
    contract:
      'A request can fail before or after its writes were committed, and its answer can be cut short, damaged or replaced.',
  },
  publishFault: {
    fault: 'message-loss',
    boundary: 'server to push service',
    level: 'harsh',
    contract:
      'The server tells devices about a change after the commit, and that request can fail.',
  },
  armPubsubFault: {
    fault: 'message-duplication',
    boundary: 'server to push service',
    level: 'harsh',
    contract:
      'The request to push a change can be repeated, fail for one topic, or carry damaged text.',
  },
  auth: {
    fault: 'session-expiry',
    boundary: 'device sign-in',
    level: 'ordinary',
    contract: 'A sign-in can expire or be ended from another device.',
  },
  protocolCut: {
    fault: 'failed-request',
    boundary: 'device to server, over HTTP',
    level: 'harsh',
    contract: 'The server can refuse an app version that is too old.',
  },
  crash: {
    fault: 'process-restart',
    boundary: 'device process',
    level: 'ordinary',
    contract: 'A tab can be closed without warning. Its database stays.',
  },
  armCrashAt: {
    fault: 'process-restart',
    boundary: 'device process, right after a protocol step',
    level: 'harsh',
    contract:
      'A tab can close just before or after a local write commits, or between sending it and hearing the answer.',
  },
  restart: {
    fault: 'memory-loss',
    boundary: 'device storage',
    level: 'harsh',
    contract:
      'A browser may delete what an app stored, for example when space runs low.',
  },
  serverCrash: {
    fault: 'process-restart',
    boundary: 'server process',
    level: 'ordinary',
    contract: 'A server can stop at any time. Its database stays.',
  },
  brokerCrash: {
    fault: 'process-restart',
    boundary: 'push service process',
    level: 'ordinary',
    contract: 'The push service can stop at any time and forgets everything.',
  },
  skew: {
    fault: 'clock-skew',
    boundary: 'device and server clocks',
    level: 'harsh',
    contract: 'The clock of a device can be wrong by a day.',
  },
  tamperLocalStorage: {
    fault: 'persistence-failure',
    boundary: 'device storage',
    level: 'extreme',
    contract: 'Stored data can be damaged.',
  },
  armStoragePressure: {
    fault: 'resource-exhaustion',
    boundary: 'device storage',
    level: 'harsh',
    contract:
      'The storage of a device can be full, in the middle of a transaction too.',
  },
  failNextOpen: {
    fault: 'persistence-failure',
    boundary: 'device storage',
    level: 'harsh',
    contract: 'A browser can fail to open the database of an app.',
  },
};

const PLENTY = 5;

async function observeSync(world: SyncWorld): Promise<Observation> {
  const states = [...world.clients.values()].map((client) =>
    client.connection()
  );
  const queues = await Promise.all(
    clientIds(world).map((device) => queuedEdits(world, device))
  );
  const upTo = (count: number) => Math.min(count, PLENTY);
  return {
    ...observeTroubles(world),
    devices: states.length,
    disconnected: states.filter((state) => state === 'disconnected').length,
    syncing: states.filter((state) => state === 'syncing').length,
    behind: await devicesBehind(world),
    waiting: upTo(queues.flatMap((queue) => queue ?? []).length),
    decided: upTo((await serverAppliedMarkers(world)).length),
    notes: upTo((await liveNotes(world, 'server')).length),
    listening: upTo(world.runtime.poolSubscriptions.size),
    forgotten: world.record.forgotten.size > 0,
    restartsOwed: world.runtime.owed.restart.size,
  };
}

export function syncDefinition(
  id: string,
  parts: SyncParts
): SystemDefinition<SyncWorld> {
  return {
    id,
    title:
      'Offline-first sync: saved writes, unreliable networks, damaged devices',
    domain: 'persistence',
    sources: [
      'platform/sync-engine/sync-engine-shared',
      'platform/sync-engine/sync-engine-client',
      'platform/sync-engine/sync-engine-server',
      'platform/sync-engine/sync-engine-harness',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Devices and server use in-memory SQLite, HTTP and the push service are in-memory endpoints, and requests carry no real bodies or headers. Two servers answer in turn, and each of them numbers what it sends by a counter of its own. The tabs of a browser share one connection to their database, hear at once when another tab saved something, and each of them sends changes and listens for updates; in the app each tab has its own connection, the news takes a moment, and as a rule only one of them sends and listens.',
    system: syncSystem(id, parts),
    overlapping: ['write', 'domain', 'server'],
    faults: FAULTS,
    watchFaults: combineFaults<SyncWorld>(
      watchDeviceFaults,
      ({ runtime }) => runtime.kernel.faults.watchFaults(),
      (world) =>
        world.kit.network.watchFaults(clientIds(world), world.session.decisions)
    ),
    invariants: [...FRAMEWORK, ...WRITES, ...RECOVERY],
    observe: observeSync,
    settle: settleSync,
    accepts: isSyncStep,
    elapse: { minMs: 10, maxMs: 30_000 },
    maxSteps: 30,
  };
}

export const SYNC = syncDefinition('services/sync', {});
export const SYNC_TARGET = systemTarget(SYNC);

export function syncSetup(seed = 1): ScenarioSetup {
  return {
    fidelity: 'in-process',
    seed,
    input: { clientCount: 0, atAppPace: false, alsoOpenFolders: false },
    network: null,
    decisions: null,
  };
}
