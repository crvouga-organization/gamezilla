import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import type { Observation } from '@pkgs/deterministic-scenario-shared-ts/features';
import type {
  ScenarioProbe,
  SystemInvariant,
} from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type {
  FaultSpec,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import type { SyncArgs } from '@pkgs/sync-engine-harness-ts/args';
import { arbSyncArgs } from '@pkgs/sync-engine-harness-ts/args';
import { exampleApp } from '@pkgs/sync-engine-harness-ts/example-app-app';
import {
  oweRestart,
  restoreAllNetwork,
} from '@pkgs/sync-engine-harness-ts/pool-support';
import { liveNotes } from '@pkgs/sync-engine-harness-ts/reads';
import { recoverAll } from '@pkgs/sync-engine-harness-ts/regression-actions';
import type { SyncApp } from '@pkgs/sync-engine-harness-ts/scenario-app';
import {
  createSyncHarness,
  syncVirtual,
} from '@pkgs/sync-engine-harness-ts/scenario-boot';
import {
  clientIds,
  inSync,
  queuedEdits,
} from '@pkgs/sync-engine-harness-ts/sync-observations';
import { SYNC_PROPERTY_DEFS } from '@pkgs/sync-engine-harness-ts/sync-properties';
import {
  ledgerViolations,
  serverAppliedMarkers,
} from '@pkgs/sync-engine-harness-ts/write-ledger';
import type { SyncAction } from './device-actions';
import {
  isSyncStep,
  observeTroubles,
  SYNC_TARGET_ACTIONS,
} from './device-actions';
import type { SyncWorld, WriteRule } from './sync-writes';
import {
  judgeWrites,
  openRecord,
  save,
  write,
  writesToKeep,
} from './sync-writes';

const SPECS = 'specs/sync-engine';
const TIGER = 'pkgs/sync-engine-shared-ts/src/tiger-invariants.ts';
const PROOFS = 'pkgs/sync-engine-harness-ts/formal/lean/manifest.json';

const STEP = {
  timing: 'step',
  domain: 'persistence',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

const SETTLED = {
  timing: 'settled',
  domain: 'recovery',
  guarantee: 'recovery',
  needs: ['virtualTime', 'partition'],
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
      'every waiting write, except on devices whose sign-in ended, whose storage was deleted or damaged, or whose database a second simulated tab with an id of its own uses too',
    evidence: 'the device, the note as it is shown and the missing text',
    basis: `${SPECS}/notes-offline.feature`,
  }),
];

const RECOVERY: readonly SystemInvariant<SyncWorld>[] = [
  {
    ...SETTLED,
    id: 'sync.saved-writes-get-one-verdict',
    contract:
      'After recovery every saved write is on the server exactly once, or its device holds a notice that it was refused, and nothing is left to send.',
    scope:
      'every saved write, except on devices whose sign-in ended or whose storage was deleted',
    severity: 'critical',
    evidence: 'the writes without exactly one outcome',
    basis: `${SPECS}/note-refused-edits.feature`,
    check: async ({ run, surface }) => {
      const open = await ledgerViolations(run, writesToKeep(surface));
      if (open.length > 0)
        throw new BrokenContract(
          'a saved write has no single outcome after recovery',
          open.join('; ')
        );
    },
  },
  {
    ...SETTLED,
    id: 'sync.devices-agree-after-recovery',
    contract:
      'Once every device is back online, each one shows exactly the notes and folders the server holds.',
    scope: 'every device after recovery',
    severity: 'critical',
    evidence: 'the first device that differs',
    basis: `${SPECS}/notes-across-devices.feature`,
    check: ({ surface: { record } }) => {
      if (record.unsettled !== null)
        throw new BrokenContract(
          'a device differs from the server after recovery',
          record.unsettled
        );
    },
  },
  {
    ...SETTLED,
    id: 'sync.healthy-devices-catch-up',
    contract:
      'Once nothing is wrong any more, a new note reaches every open device within 3 seconds, without the device being asked to look.',
    domain: 'realtime',
    guarantee: 'eventual',
    scope: 'every device, for one note written after recovery',
    severity: 'high',
    evidence: 'how many devices do not show the note, or that it was not saved',
    basis: `${SPECS}/notes-arrive-quickly.feature`,
    check: ({ surface: { record } }) => {
      if (record.late !== null)
        throw new BrokenContract(
          'a healthy device did not catch up by itself',
          record.late
        );
    },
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
    contract: 'A tab can close between saving, sending and hearing the answer.',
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

async function devicesBehind(world: SyncWorld): Promise<number> {
  const onServer = JSON.stringify(await liveNotes(world, 'server'));
  const onDevices = await Promise.all(
    clientIds(world).map((device) => liveNotes(world, device))
  );
  return onDevices.filter((notes) => JSON.stringify(notes) !== onServer).length;
}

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

const NEVER_EFFECTIVE = 'staysInSync';

const VIRTUAL_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => syncVirtual(),
});

const CATCH_UP_MS = 3_000;

function stoppedDevices({ runtime, clients }: SyncWorld): readonly string[] {
  return [...runtime.kernel.metas.keys()].filter((id) => !clients.has(id));
}

async function recover({
  run,
  surface,
}: ScenarioProbe<SyncWorld>): Promise<void> {
  surface.clearEdgeFaults();
  for (const device of stoppedDevices(surface)) oweRestart(surface, device);
  await restoreAllNetwork(surface);
  await run.apply(recoverAll);
  try {
    await surface.runtime.kit.drainUntilInSync();
    const stopped = stoppedDevices(surface);
    if (stopped.length > 0)
      surface.record.unsettled = `${stopped.join(', ')} did not start again`;
    else if (!(await inSync(surface)))
      surface.record.unsettled = 'it agreed and differs again';
  } catch (error) {
    surface.record.unsettled =
      error instanceof Error ? error.message : String(error);
  }
}

async function writeOnceMore(world: SyncWorld): Promise<void> {
  const [by] = clientIds(world);
  const { record } = world;
  if (by === undefined || record.unsettled !== null) return;
  const before = record.writes.length;
  await save(world, { by, note: 0, refused: false });
  if (record.writes.length === before) {
    record.late = `${by} could not save a note`;
    return;
  }
  await world.advance(CATCH_UP_MS);
  if (!(await inSync(world)))
    record.late = `${String(await devicesBehind(world))} of ${String(world.clients.size)} devices`;
}

async function settleSync(probe: ScenarioProbe<SyncWorld>): Promise<void> {
  await recover(probe);
  await writeOnceMore(probe.surface);
  await judgeWrites(probe);
}

export type SyncParts = {
  readonly app?: SyncApp;
  readonly actions?: readonly SyncAction[];
};

export function syncTarget(id: string, parts: SyncParts): ScenarioTarget {
  const system = defineSystem<SyncWorld, SyncArgs>({
    name: id,
    args: {
      rowImageFanout: true,
      liveResendOnReconnect: false,
      bufferOutboundLive: false,
      clientCount: 2,
    },
    sample: () => gen(arbSyncArgs()),
    runtimes: [VIRTUAL_RUNTIME],
    create: async (session, args) => ({
      ...(await createSyncHarness(session, parts.app ?? exampleApp, args)),
      record: openRecord(),
      stopped: new WeakSet(),
    }),
    actions: [...(parts.actions ?? SYNC_TARGET_ACTIONS), write],
    properties: SYNC_PROPERTY_DEFS.filter(
      ({ name }) => name !== NEVER_EFFECTIVE
    ),
  });
  return systemTarget<SyncWorld>({
    id,
    title:
      'Offline-first sync: saved writes, unreliable networks, damaged devices',
    domain: 'persistence',
    sources: [
      'pkgs/sync-engine-shared-ts',
      'pkgs/sync-engine-client-ts',
      'pkgs/sync-engine-server-ts',
      'pkgs/sync-engine-harness-ts',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Devices and server use in-memory SQLite, HTTP and the push service are in-memory endpoints, and requests carry no real bodies or headers. A second tab gets an id of its own, while all tabs of a browser share one in the app.',
    system,
    overlapping: ['write', 'domain', 'server'],
    faults: FAULTS,
    invariants: [...FRAMEWORK, ...WRITES, ...RECOVERY],
    observe: observeSync,
    settle: settleSync,
    accepts: isSyncStep,
    elapse: { minMs: 10, maxMs: 30_000 },
    maxSteps: 30,
  });
}

export const SYNC_TARGET = syncTarget('services/sync', {});
