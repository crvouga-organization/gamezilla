import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import type {
  ScenarioProbe,
  SystemInvariant,
} from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import {
  oweRestart,
  resetClockSkews,
  restoreAllNetwork,
  restoreNetworkForIdle,
} from '@pkgs/sync-engine-harness-ts/pool-support';
import { liveNotes } from '@pkgs/sync-engine-harness-ts/reads';
import { recoverAll } from '@pkgs/sync-engine-harness-ts/regression-actions';
import {
  clientIds,
  inSync,
  queuedEdits,
} from '@pkgs/sync-engine-harness-ts/sync-observations';
import { ledgerViolations } from '@pkgs/sync-engine-harness-ts/write-ledger';
import { isDown, thePushService, theServer } from './device-actions';
import type { SyncWorld } from './sync-writes';
import { judgeWrites, save, writesToKeep } from './sync-writes';

const SPECS = 'specs/sync-engine';

const SETTLED = {
  timing: 'settled',
  domain: 'recovery',
  guarantee: 'recovery',
  needs: ['virtualTime', 'partition'],
  trust: 'proven',
} as const;

export const RECOVERY: readonly SystemInvariant<SyncWorld>[] = [
  {
    ...SETTLED,
    id: 'sync.devices-recover-by-themselves',
    contract:
      'Once the network and the server work again, a running device sends what was written on it and shows what the server holds, although nobody restarts or reconnects it.',
    guarantee: 'eventual',
    scope:
      'every device that kept running and connected with an undamaged database of its own, within 90 seconds after the last trouble',
    severity: 'critical',
    evidence:
      'the device, and what it still has to send or how its notes differ',
    basis: `${SPECS}/notes-offline.feature`,
    check: ({ surface: { record } }) => {
      if (record.stuck !== null)
        throw new BrokenContract(
          'a device did not recover by itself',
          record.stuck
        );
    },
  },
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

function healthyDevices(world: SyncWorld): readonly string[] {
  return clientIds(world).filter(
    (device) =>
      !world.runtime.owed.restart.has(device) &&
      world.clients.get(device)?.connection() !== 'disconnected' &&
      !world.record.unlikeTheApp.has(device)
  );
}

async function endTheTrouble(world: SyncWorld): Promise<void> {
  world.clearEdgeFaults();
  world.clearFailNextOpen();
  restoreNetworkForIdle(world);
  resetClockSkews(world);
  if (isDown(world, theServer))
    await world.node('server').restart({ preserveLocalDb: true });
  if (isDown(world, thePushService)) await world.brokerRestart();
  for (const client of world.clients.values()) {
    client.online(true);
    client.foreground(true);
  }
}

async function whatIsLeft(
  world: SyncWorld,
  devices: readonly string[]
): Promise<string | null> {
  const onServer = JSON.stringify(await liveNotes(world, 'server'));
  for (const device of devices) {
    const waiting = await queuedEdits(world, device);
    if (waiting === null) return `${device} is gone`;
    if (waiting.length > 0)
      return `${device} still has to send ${waiting.join(', ')}`;
    const shown = JSON.stringify(await liveNotes(world, device));
    if (shown !== onServer)
      return `${device} shows ${shown}, the server holds ${onServer}`;
  }
  return null;
}

const PAUSES_MS = [500, 1_500, 8_000, 20_000, 60_000] as const;

async function recoverUnaided(world: SyncWorld): Promise<void> {
  const devices = healthyDevices(world);
  await endTheTrouble(world);
  for (const pause of PAUSES_MS) {
    await world.advance(pause);
    world.record.stuck = await whatIsLeft(world, devices);
    if (world.record.stuck === null) return;
  }
}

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

export async function devicesBehind(world: SyncWorld): Promise<number> {
  const onServer = JSON.stringify(await liveNotes(world, 'server'));
  const onDevices = await Promise.all(
    clientIds(world).map((device) => liveNotes(world, device))
  );
  return onDevices.filter((notes) => JSON.stringify(notes) !== onServer).length;
}

const CATCH_UP_MS = 3_000;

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

export async function settleSync(
  probe: ScenarioProbe<SyncWorld>
): Promise<void> {
  await recoverUnaided(probe.surface);
  await recover(probe);
  await writeOnceMore(probe.surface);
  await judgeWrites(probe);
}
