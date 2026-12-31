import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type {
  ScenarioProbe,
  SystemInvariant,
} from '@platform/deterministic-scenario-shared/system-definition';
import sql from '@platform/sql-shared/sql';
import { syncCommands } from './device-actions';
import { isDown, thePushService, theServer } from './device-faults';
import { insertCatalogNote } from './insert-catalog-note';
import { SPACE_MEMBERSHIP_SESSION } from './membership-query';
import { setFolder, setNote } from './mutations';
import {
  oweRestart,
  resetClockSkews,
  restoreAllNetwork,
  restoreNetworkForIdle,
} from './pool-support';
import { notesAllQuery } from './queries';
import { liveFolders, liveNotes } from './reads';
import { recoverAll } from './regression-actions';
import { clientIds, clock, inSync, queuedEdits } from './sync-observations';
import type { SyncWorld } from './sync-writes';
import { judgeWrites, writeNewNote, writesToKeep } from './sync-writes';
import { ledgerViolations } from './write-ledger';

const SPECS = 'platform/sync-engine/specs';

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
      'every device that kept running and connected with an undamaged database, within 90 seconds after the last trouble',
    severity: 'critical',
    evidence:
      'the device, and what it still has to send or how its notes and folders differ',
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
  {
    ...SETTLED,
    id: 'sync.returning-shows-what-changed',
    contract:
      'Whoever comes back to the app sees within 15 seconds what changed while it was hidden.',
    guarantee: 'eventual',
    scope:
      'one device, hidden for 3 seconds after recovery while another one writes a note and the server announces one',
    severity: 'high',
    evidence: 'how the notes and folders of the device differ from the server',
    basis: 'product/friends/specs/relationships-after-time-away.feature',
    check: ({ surface: { record } }) => {
      if (record.outdated !== null)
        throw new BrokenContract(
          'a device that came back shows an old state',
          record.outdated
        );
    },
  },
  {
    ...SETTLED,
    id: 'sync.lost-notice-is-made-up-for',
    contract:
      'When the notice about a change got lost, the next one brings every open device up to date within 3 seconds, with the change it missed.',
    domain: 'realtime',
    guarantee: 'eventual',
    scope:
      'every device, for a folder and then a note somebody else makes after recovery, the folder without a notice',
    severity: 'high',
    evidence: 'how the notes and folders of a device differ from the server',
    basis: `${SPECS}/notes-across-devices.feature`,
    check: ({ surface: { record } }) => {
      if (record.missed !== null)
        throw new BrokenContract(
          'a device does not notice that it missed a change',
          record.missed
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
  const { authStatusByDevice } = world.runtime.kernel;
  for (const client of world.clients.values()) {
    if (authStatusByDevice.get(client.deviceId) === 'refreshUnavailable')
      authStatusByDevice.set(client.deviceId, 'valid');
    client.online(true);
    client.foreground(true);
  }
}

function membershipOnly(world: SyncWorld, device: string): boolean {
  return (
    world.runtime.kernel.metas.get(device)?.lastSessionQuery?.name ===
    SPACE_MEMBERSHIP_SESSION.name
  );
}

async function visibleNotes(
  world: SyncWorld,
  device: string
): Promise<ReadonlySet<string>> {
  const actor = world.clients.get(device)?.actorId;
  const rows = await world.server.db.query(sql<{ id: string }>`
    SELECT n.id FROM notes n
    JOIN spaces_users u ON n.space_id = u.space_id
    WHERE u.user_id = ${actor} AND u.deleted_at IS NULL
  `);
  return new Set(rows.map(({ id }) => id));
}

async function contentOf(
  world: SyncWorld,
  nodeId: string,
  ids?: ReadonlySet<string>
): Promise<string> {
  const notes = await liveNotes(world, nodeId);
  return JSON.stringify(
    ids === undefined
      ? { notes, folders: await liveFolders(world, nodeId) }
      : notes.filter(({ id }) => ids.has(id))
  );
}

async function whatIsLeft(
  world: SyncWorld,
  devices: readonly string[],
  beforeRecovery = false
): Promise<string | null> {
  for (const device of devices) {
    const waiting = await queuedEdits(world, device);
    if (waiting === null) return `${device} is gone`;
    if (waiting.length > 0)
      return `${device} still has to send ${waiting.join(', ')}`;
    const ids =
      beforeRecovery && membershipOnly(world, device)
        ? await visibleNotes(world, device)
        : undefined;
    const shown = await contentOf(world, device, ids);
    const expected = await contentOf(world, 'server', ids);
    if (shown !== expected)
      return `${device} shows ${shown}, the server holds ${expected}`;
  }
  return null;
}

const PAUSES_MS = [500, 1_500, 8_000, 20_000, 60_000] as const;

async function recoverUnaided(world: SyncWorld): Promise<void> {
  const devices = healthyDevices(world);
  await endTheTrouble(world);
  for (const pause of PAUSES_MS) {
    await world.advance(pause);
    world.record.stuck = await whatIsLeft(world, devices, true);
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
  for (const device of clientIds(surface)) {
    if (membershipOnly(surface, device))
      await run.apply(syncCommands.subscribe, device, notesAllQuery.name);
  }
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
  const onServer = await contentOf(world, 'server');
  const onDevices = await Promise.all(
    clientIds(world).map((device) => contentOf(world, device))
  );
  return onDevices.filter((content) => content !== onServer).length;
}

const PAUSES_AFTER_NEWS_MS = [250, 750, 2_000] as const;

async function writeOnceMore(world: SyncWorld): Promise<void> {
  const [by] = clientIds(world);
  const { record } = world;
  if (by === undefined || record.unsettled !== null) return;
  const before = record.writes.length;
  await writeNewNote(world, by);
  if (record.writes.length === before) {
    record.late = `${by} could not save a note`;
    return;
  }
  for (const pause of PAUSES_AFTER_NEWS_MS) {
    await world.advance(pause);
    if (await inSync(world)) return;
  }
  record.late = `${String(await devicesBehind(world))} of ${String(world.clients.size)} devices`;
}

const AWAY_MS = 3_000;

const PAUSES_AFTER_RETURN_MS = [500, 1_500, 4_000, 9_000] as const;

async function leaveAndReturn(world: SyncWorld): Promise<void> {
  const { clients, record, server } = world;
  const devices = clientIds(world);
  const [by, away = by] = [devices[0], devices.at(-1)];
  if (by === undefined || away === undefined) return;
  if (record.unsettled !== null || record.late !== null) return;
  clients.get(away)?.foreground(false);
  await writeNewNote(world, by);
  await insertCatalogNote(server, {
    id: 'announced',
    body: 'written while nobody looked',
    notify: true,
  });
  await world.advance(AWAY_MS);
  clients.get(away)?.foreground(true);
  for (const pause of PAUSES_AFTER_RETURN_MS) {
    await world.advance(pause);
    record.outdated = await whatIsLeft(world, [away]);
    if (record.outdated === null) return;
  }
}

const WRITTEN_ELSEWHERE = [
  [setFolder, { id: 'missed', title: 'made elsewhere' }],
  [setNote, { id: 'noticed', body: 'written elsewhere' }],
] as const;

async function missOneNotice(world: SyncWorld): Promise<void> {
  const { record, server } = world;
  if (record.unsettled !== null || record.late !== null) return;
  if (record.outdated !== null) return;
  world.node('server').publishFault(1);
  for (const [index, [{ name }, args]] of WRITTEN_ELSEWHERE.entries())
    await server.handlers.handleMutations([
      {
        id: `elsewhere-${args.id}`,
        name,
        args: JSON.stringify(args),
        clientId: 'elsewhere',
        seq: index + 1,
        createdAt: new Date(clock(world)).toISOString(),
        originTraceparent: null,
      },
    ]);
  for (const pause of PAUSES_AFTER_NEWS_MS) {
    await world.advance(pause);
    record.missed = await whatIsLeft(world, clientIds(world));
    if (record.missed === null) return;
  }
}

export async function settleSync(
  probe: ScenarioProbe<SyncWorld>
): Promise<void> {
  await recoverUnaided(probe.surface);
  await recover(probe);
  await writeOnceMore(probe.surface);
  await leaveAndReturn(probe.surface);
  await missOneNotice(probe.surface);
  await judgeWrites(probe);
}
