import { afterEach, expect, test } from 'bun:test';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
} from '@opentelemetry/api';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { installSyncPerformance } from '@pkgs/observability-root-shared-ts/metric-contract';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import { createLocalSyncEngine } from '@pkgs/sync-engine-client-ts/create-local-sync-engine';
import { createControllableLifecycle } from '@pkgs/sync-engine-shared-ts/app-lifecycle';
import { syncEngineLocalSchema } from '@pkgs/sync-engine-shared-ts/tables';

afterEach(() => metrics.disable());

function recordedReconnects() {
  const recorded: string[] = [];
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: (name: string) => ({
      add: (_value: number, attributes: MetricAttributes = {}) => {
        const target = String(attributes['app.sync.target']);
        if (name === 'sync.work.target' && target.startsWith('reconnect'))
          recorded.push(`${target} ${String(attributes['app.outcome'])}`);
      },
    }),
    createHistogram: () => ({ record: () => {} }),
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
  return recorded;
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 500; turn += 1) await Promise.resolve();
}

async function connectedEngine() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const time = createHarnessClock();
  const lifecycle = createControllableLifecycle();
  const server = { reachable: true };
  const engine = await createLocalSyncEngine({
    db,
    localSchema: { domainSchema: syncEngineLocalSchema, cacheTableNames: [] },
    mutationRegistry: {},
    getMutationEnv: () => ({
      actorId: 'alice',
      deviceId: 'device',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(time.clock.now()),
      createId: () => 'id',
    }),
    getClientId: () => 'device',
    sessionQueries: [],
    postQueries: async (requests) => {
      if (!server.reachable)
        throw Object.assign(new Error('server unreachable'), {
          name: 'HttpNetworkError',
        });
      return requests.map(() => ({ status: 'not_modified' as const }));
    },
    postMutations: async () => ({
      ok: true,
      serverTimeMs: 0,
      verdicts: [],
      ackSeq: 0,
    }),
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    lifecycle: lifecycle.lifecycle,
    now: time.clock.now,
    timers: time.timers,
    createId: () => 'id',
    reconcileIntervalMs: 0,
  });
  await engine.connect();
  engine.subscribeQuery('rows', {});
  await settle();
  return {
    server,
    lifecycle,
    refresh: async () => {
      void engine.refreshQueries();
      await settle();
    },
    close: async () => {
      await engine.disconnect();
      await db.disconnect();
    },
  };
}

test('a device that loses the app while online is timed getting back in step', async () => {
  const recorded = recordedReconnects();
  const stop = installSyncPerformance(() => 0, { cohort: () => 'foreground' });
  const device = await connectedEngine();
  try {
    device.server.reachable = false;
    await device.refresh();
    await device.refresh();
    expect(recorded).toEqual([]);
    device.server.reachable = true;
    await device.refresh();
    expect(recorded).toEqual(['reconnect-fast good', 'reconnect-tail good']);
    await device.refresh();
    expect(recorded).toHaveLength(2);
  } finally {
    await device.close();
    stop();
  }
});

test('a single unanswered request is not a lost app', async () => {
  const recorded = recordedReconnects();
  const stop = installSyncPerformance(() => 0, { cohort: () => 'foreground' });
  const device = await connectedEngine();
  try {
    device.server.reachable = false;
    await device.refresh();
    device.server.reachable = true;
    await device.refresh();
    expect(recorded).toEqual([]);
  } finally {
    await device.close();
    stop();
  }
});

test('a device that goes offline after losing the app is timed once', async () => {
  const recorded = recordedReconnects();
  const stop = installSyncPerformance(() => 0, { cohort: () => 'foreground' });
  const device = await connectedEngine();
  try {
    device.server.reachable = false;
    await device.refresh();
    await device.refresh();
    device.lifecycle.setOnline(false);
    device.server.reachable = true;
    device.lifecycle.setOnline(true);
    await settle();
    expect(recorded).toEqual(['reconnect-fast good', 'reconnect-tail good']);
  } finally {
    await device.close();
    stop();
  }
});
