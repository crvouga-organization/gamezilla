import { beforeAll, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { SyncApiAuthError } from '@platform/sync-engine-client/sync-http-client';
import { exampleLocalSchema } from '@platform/sync-engine-harness/local-schema';
import {
  requiresOnlineNote,
  setNote,
} from '@platform/sync-engine-harness/mutations';
import { exampleMutationRegistry } from '@platform/sync-engine-harness/registries';
import { warmEngine } from '@platform/sync-engine-harness/warm-engine';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { MAX_MUTATIONS_BODY_BYTES } from '@platform/sync-engine-shared/v2';
import { mutationVerdict } from '@platform/sync-engine-snapshots-client/mutation-status';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';

beforeAll(warmEngine);

async function settle(): Promise<void> {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
}

type Failure = () => Error;

type Server = {
  reads: 'answered' | 'lost' | 'needs-update';
  uploads: 'answered' | 'lost';
  readonly asked: string[];
};

function deviceSetup(time: ReturnType<typeof createHarnessClock>) {
  const { createId } = createHarnessIds('online-only-after-hiccup');
  const env = {
    actorId: 'alice',
    deviceId: 'device',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(time.clock.now()),
    createId,
  };
  return { env, createId };
}

type DeviceSetup = ReturnType<typeof deviceSetup>;

async function createDeviceEngine(args: {
  readonly db: SqlClientImplBunSqlite;
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly control: ReturnType<typeof createControllableLifecycle>;
  readonly queryFailures: Failure[];
  readonly uploadFailures: Failure[];
  readonly server: Server;
  readonly setup: DeviceSetup;
}) {
  const { db, time, control, queryFailures, uploadFailures, server, setup } =
    args;
  return createLocalSyncEngine({
    db,
    localSchema: exampleLocalSchema,
    mutationRegistry: exampleMutationRegistry,
    getMutationEnv: () => setup.env,
    getClientId: () => 'device',
    sessionQueries: [{ name: 'notes', params: {} }],
    postQueries: async (batch) => {
      const failure = queryFailures.shift();
      if (failure !== undefined) throw failure();
      if (server.reads === 'lost') throw new HttpNetworkError('never answered');
      if (server.reads === 'needs-update')
        throw new SyncApiAuthError('upgrade_required');
      server.asked.push(...batch.map((query) => query.name));
      return batch.map(() => ({ status: 'not_modified' as const }));
    },
    postMutations: async (rows) => {
      const failure = uploadFailures.shift();
      if (failure !== undefined) throw failure();
      if (server.uploads === 'lost')
        throw new HttpNetworkError('never answered');
      return {
        ok: true,
        serverTimeMs: time.clock.now(),
        ackSeq: 0,
        verdicts: rows.map((row) => ({
          mutationId: row.id,
          status: 'applied' as const,
        })),
      };
    },
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: time.clock.now,
    timers: time.timers,
    createId: setup.createId,
    lifecycle: control.lifecycle,
    reconcileIntervalMs: 0,
  });
}

async function openLiveDevice() {
  const db = SqlClientImplBunSqlite.openMemory();
  const time = createHarnessClock();
  const control = createControllableLifecycle({ online: true });
  const queryFailures: Failure[] = [];
  const uploadFailures: Failure[] = [];
  const server: Server = { reads: 'answered', uploads: 'lost', asked: [] };
  const setup = deviceSetup(time);
  const { env, createId } = setup;
  const engine = await createDeviceEngine({
    db,
    time,
    control,
    queryFailures,
    uploadFailures,
    server,
    setup,
  });
  const client = createMutationClient({
    db: engine.db,
    registry: exampleMutationRegistry,
    env,
    ids: { clientId: 'device' },
    connectivity: { isOnline: () => engine.status.getSnapshot().online },
    createId,
  });
  await engine.connect();
  await engine.waitForFirstSync();
  await settle();
  expect(engine.status.getSnapshot().online).toBe(true);
  expect(engine.status.getSnapshot().hasSynced).toBe(true);
  return {
    engine,
    control,
    clock: time.clock,
    queryFailures,
    uploadFailures,
    server,
    announce: (id: string) =>
      client.mutate(requiresOnlineNote, { id, body: 'at noon' }),
    write: (id: string, body = 'draft') => client.mutate(setNote, { id, body }),
    pass: async (ms: number) => {
      time.clock.advance(ms);
      await settle();
    },
    close: async () => {
      await client.drain();
      await engine.disconnect();
      await db.disconnect();
    },
  };
}

type LiveDevice = Awaited<ReturnType<typeof openLiveDevice>>;

async function withLiveDevice(
  run: (device: LiveDevice) => Promise<void>
): Promise<void> {
  const device = await openLiveDevice();
  try {
    await run(device);
  } finally {
    await device.close();
  }
}

function refusedOffline(result: Awaited<ReturnType<LiveDevice['announce']>>) {
  return (
    !result.ok && result.failures.some((failure) => failure.code === 'OFFLINE')
  );
}

// regression: sync-hiccup-refuses-online-only-actions
test('one failed refresh on a live connection does not refuse an online-only action', async () => {
  await withLiveDevice(async (device) => {
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    await device.engine.refreshQueries();
    await settle();
    expect(device.engine.status.getSnapshot().lastError).not.toBeNull();
    expect(device.engine.status.getSnapshot().online).toBe(true);
    expect((await device.announce('fire-drill')).ok).toBe(true);
  });
});

// regression: sync-hiccup-refuses-online-only-actions
test('a server error answering a refresh does not refuse an online-only action', async () => {
  await withLiveDevice(async (device) => {
    device.queryFailures.push(() => new Error('POST /api/query → 502'));
    device.queryFailures.push(() => new Error('POST /api/query → 502'));
    await device.engine.refreshQueries();
    await device.engine.refreshQueries();
    await settle();
    expect(device.engine.status.getSnapshot().online).toBe(true);
    expect((await device.announce('fire-drill')).ok).toBe(true);
  });
});

// regression: sync-hiccup-refuses-online-only-actions
test('one failed save on a live connection does not refuse an online-only action', async () => {
  await withLiveDevice(async (device) => {
    device.uploadFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    expect((await device.write('draft')).ok).toBe(true);
    await settle();
    expect(device.engine.status.getSnapshot().lastError).not.toBeNull();
    expect(device.engine.status.getSnapshot().online).toBe(true);
    expect((await device.announce('fire-drill')).ok).toBe(true);
  });
});

test('a device that goes offline still has online-only actions refused', async () => {
  await withLiveDevice(async (device) => {
    device.control.setOnline(false);
    expect(refusedOffline(await device.announce('fire-drill'))).toBe(true);
  });
});

test('a server that stays unreachable still has online-only actions refused', async () => {
  await withLiveDevice(async (device) => {
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    await device.engine.refreshQueries();
    await device.engine.refreshQueries();
    await settle();
    expect(device.engine.status.getSnapshot().online).toBe(false);
    expect(refusedOffline(await device.announce('fire-drill'))).toBe(true);
  });
});

// regression: online-only-action-accepted-in-hiccup-never-settles
test('an online-only action taken during a hiccup is refused once the connection proves lost', async () => {
  await withLiveDevice(async (device) => {
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    await device.engine.refreshQueries();
    await settle();
    expect(device.engine.status.getSnapshot().online).toBe(true);
    const taken = await device.announce('fire-drill');
    if (!taken.ok) throw new Error('the hiccup refused the announcement');
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    await device.engine.refreshQueries();
    await settle();
    expect(device.engine.status.getSnapshot().online).toBe(false);
    expect(await mutationVerdict(device.engine.db, taken.mutationId)).toEqual({
      status: 'rejected',
      code: 'OFFLINE',
      message: 'This action needs a connection.',
    });
  });
});

// regression: online-only-action-sent-before-trouble-refused
test('an online-only action taken before the trouble began keeps waiting for its verdict', async () => {
  await withLiveDevice(async (device) => {
    const taken = await device.announce('stop-adding-puzzles');
    if (!taken.ok) throw new Error('the live device refused the announcement');
    device.clock.advance(1_000);
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    await device.engine.refreshQueries();
    await device.engine.refreshQueries();
    await settle();
    expect(device.engine.status.getSnapshot().online).toBe(false);
    expect(await mutationVerdict(device.engine.db, taken.mutationId)).toEqual({
      status: 'pending',
    });
  });
});

test('a write that is not online-only stays queued when the connection proves lost', async () => {
  await withLiveDevice(async (device) => {
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    const taken = await device.write('draft');
    if (!taken.ok) throw new Error('the draft was refused');
    await device.engine.refreshQueries();
    await device.engine.refreshQueries();
    await settle();
    expect(device.engine.status.getSnapshot().online).toBe(false);
    expect(await mutationVerdict(device.engine.db, taken.mutationId)).toEqual({
      status: 'pending',
    });
  });
});

test('a reachable server again accepts online-only actions after an outage', async () => {
  await withLiveDevice(async (device) => {
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    device.queryFailures.push(() => new HttpNetworkError('net::ERR_FAILED'));
    await device.engine.refreshQueries();
    await device.engine.refreshQueries();
    await device.engine.refreshQueries();
    await settle();
    expect(device.engine.status.getSnapshot().online).toBe(true);
    expect(device.engine.status.getSnapshot().lastError).toBeNull();
    expect((await device.announce('fire-drill')).ok).toBe(true);
  });
});

const NEXT_UPLOAD_MS = 10_000;

// regression: answered-upload-leaves-app-offline
test('a server that answers a waiting change accepts online-only actions at once', async () => {
  await withLiveDevice(async (device) => {
    const taken = await device.write('draft');
    if (!taken.ok) throw new Error('the draft was refused');
    await settle();
    await device.pass(NEXT_UPLOAD_MS);
    expect(device.engine.status.getSnapshot().online).toBe(false);
    expect(refusedOffline(await device.announce('fire-drill'))).toBe(true);

    device.server.asked.length = 0;
    device.server.uploads = 'answered';
    await device.pass(NEXT_UPLOAD_MS);

    expect(await mutationVerdict(device.engine.db, taken.mutationId)).toEqual({
      status: 'confirmed',
    });
    expect(device.engine.status.getSnapshot().online).toBe(true);
    expect((await device.announce('fire-drill')).ok).toBe(true);
    expect(device.server.asked).toEqual(['notes']);
  });
});

async function loseTheServer(device: LiveDevice): Promise<void> {
  device.server.reads = 'lost';
  await device.engine.refreshQueries();
  await device.engine.refreshQueries();
  await settle();
  expect(device.engine.status.getSnapshot().online).toBe(false);
}

test('a change that the device refuses by itself does not end an outage', async () => {
  await withLiveDevice(async (device) => {
    await loseTheServer(device);
    const taken = await device.write(
      'novel',
      'x'.repeat(MAX_MUTATIONS_BODY_BYTES)
    );
    if (!taken.ok) throw new Error('the novel was refused too early');
    await settle();
    expect(
      await mutationVerdict(device.engine.db, taken.mutationId)
    ).toMatchObject({ status: 'rejected' });
    expect(device.engine.status.getSnapshot().online).toBe(false);
    expect(refusedOffline(await device.announce('fire-drill'))).toBe(true);
  });
});

test('an app that must be updated stays offline when a change is answered', async () => {
  await withLiveDevice(async (device) => {
    await loseTheServer(device);
    device.server.reads = 'needs-update';
    await device.engine.refreshQueries();
    device.server.uploads = 'answered';
    const taken = await device.write('draft');
    if (!taken.ok) throw new Error('the draft was refused');
    await settle();
    expect(await mutationVerdict(device.engine.db, taken.mutationId)).toEqual({
      status: 'confirmed',
    });
    expect(device.engine.status.getSnapshot()).toMatchObject({
      online: false,
      upgradeRequired: true,
    });
  });
});
