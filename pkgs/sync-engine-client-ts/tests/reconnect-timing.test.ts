import { afterEach, expect, test } from 'bun:test';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
} from '@opentelemetry/api';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { HttpNetworkError } from '@pkgs/http-client-shared-ts/http-network-error';
import { installSyncPerformance } from '@pkgs/observability-root-shared-ts/metric-contract';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import { createLocalSyncEngine } from '@pkgs/sync-engine-client-ts/create-local-sync-engine';
import { syncEngineLocalSchema } from '@pkgs/sync-engine-shared-ts/tables';

afterEach(() => metrics.disable());

async function settle(): Promise<void> {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
}

function recordReconnects(): string[] {
  const reconnects: string[] = [];
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: (name: string) => ({
      add: (_value: number, attributes: MetricAttributes = {}) => {
        const target = String(attributes['app.sync.target']);
        if (name === 'sync.work.target' && target.startsWith('reconnect'))
          reconnects.push(`${target}:${attributes['app.outcome']}`);
      },
    }),
    createHistogram: () => ({ record: () => {} }),
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
  return reconnects;
}

async function openDevice() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const time = createHarnessClock();
  const asked: string[] = [];
  const app = { reachable: true, answersAfterMs: 0, asked };
  const stop = installSyncPerformance(time.clock.now, {
    timers: time.timers,
    cohort: () => 'foreground',
  });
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
    sessionQueries: [{ name: 'notes', params: {} }],
    postQueries: async (batch) => {
      time.clock.advance(app.answersAfterMs);
      if (!app.reachable) throw new HttpNetworkError('net::ERR_FAILED');
      app.asked.push(...batch.map((query) => query.name));
      return batch.map(() => ({ status: 'not_modified' as const }));
    },
    postMutations: async () => ({
      ok: true,
      serverTimeMs: 0,
      verdicts: [],
      ackSeq: 0,
    }),
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: time.clock.now,
    timers: time.timers,
    createId: () => 'id',
    reconcileIntervalMs: 0,
  });
  await engine.connect();
  await engine.waitForFirstSync();
  await settle();
  return {
    app,
    engine,
    refresh: async () => {
      await engine.refreshQueries();
      await settle();
    },
    close: async () => {
      await engine.disconnect();
      await db.disconnect();
      stop();
    },
  };
}

// regression: reconnect-after-unreachable-app-never-timed
test('an app out of reach of a browser that stayed online is timed once found again', async () => {
  const reconnects = recordReconnects();
  const device = await openDevice();
  try {
    device.app.reachable = false;
    device.app.answersAfterMs = 10_000;
    await device.refresh();
    await device.refresh();
    await device.refresh();
    expect(device.engine.status.getSnapshot().online).toBe(false);
    expect(reconnects).toEqual([]);

    device.app.reachable = true;
    device.app.answersAfterMs = 1_500;
    await device.refresh();
    expect(reconnects).toEqual(['reconnect-fast:bad', 'reconnect-tail:good']);

    await device.refresh();
    expect(reconnects).toHaveLength(2);
  } finally {
    await device.close();
  }
});

// regression: reconnect-through-one-query-left-the-rest-behind
test('an app found again by one query is asked for the rest at once', async () => {
  const reconnects = recordReconnects();
  const device = await openDevice();
  try {
    device.app.reachable = false;
    await device.refresh();
    await device.refresh();
    device.app.reachable = true;
    device.app.asked.length = 0;

    device.engine.subscribeQuery('tasks', {});
    await settle();

    expect(device.app.asked).toEqual(['tasks', 'notes']);
    expect(reconnects).toEqual(['reconnect-fast:good', 'reconnect-tail:good']);
  } finally {
    await device.close();
  }
});

test('one unanswered refresh on a live connection times no reconnection', async () => {
  const reconnects = recordReconnects();
  const device = await openDevice();
  try {
    device.app.reachable = false;
    await device.refresh();
    device.app.reachable = true;
    await device.refresh();
    expect(reconnects).toEqual([]);
  } finally {
    await device.close();
  }
});
