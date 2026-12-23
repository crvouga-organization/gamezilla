import { afterEach, expect, test } from 'bun:test';
import {
  type Attributes,
  createNoopMeter,
  type Meter,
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
      add: (_value: number, attributes: Attributes = {}) => {
        const target = String(attributes['app.sync.target']);
        if (name === 'sync.work.target' && target.startsWith('reconnect'))
          reconnects.push(`${target}:${String(attributes['app.outcome'])}`);
      },
    }),
    createHistogram: () => ({ record: () => {} }),
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
  return reconnects;
}

function answering(app: App, time: ReturnType<typeof createHarnessClock>) {
  return (batch: readonly { readonly name: string }[]) => {
    app.attempts += 1;
    time.clock.advance(app.answersAfterMs);
    if (!app.reachable)
      return Promise.reject(new HttpNetworkError('net::ERR_FAILED'));
    app.asked.push(...batch.map((query) => query.name));
    return Promise.resolve(
      batch.map(() => ({ status: 'not_modified' as const }))
    );
  };
}

async function openDevice(reconcileIntervalMs = 0) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const time = createHarnessClock();
  const asked: string[] = [];
  const waiting: (() => void)[] = [];
  const app = {
    reachable: true,
    answersAfterMs: 0,
    asked,
    attempts: 0,
    waiting,
  };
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
    waitUntilAvailable: () =>
      app.reachable
        ? Promise.resolve()
        : new Promise<void>((resolve) => waiting.push(resolve)),
    postQueries: answering(app, time),
    postMutations: () =>
      Promise.resolve({
        ok: true,
        serverTimeMs: 0,
        verdicts: [],
        ackSeq: 0,
      }),
    isAuthRevoked: () => false,
    deleteDatabase: () => Promise.resolve(undefined),
    now: time.clock.now,
    timers: time.timers,
    createId: () => 'id',
    reconcileIntervalMs,
  });
  await engine.connect();
  await engine.waitForFirstSync();
  await settle();
  return deviceHandle(app, engine, time, async () => {
    await engine.disconnect();
    await db.disconnect();
    stop();
  });
}

type App = {
  reachable: boolean;
  answersAfterMs: number;
  attempts: number;
  readonly asked: string[];
  readonly waiting: (() => void)[];
};

function deviceHandle(
  app: App,
  engine: Awaited<ReturnType<typeof createLocalSyncEngine>>,
  time: ReturnType<typeof createHarnessClock>,
  close: () => Promise<void>
) {
  return {
    app,
    engine,
    close,
    pass: async (ms: number) => {
      time.clock.advance(ms);
      await settle();
    },
    reach: async () => {
      app.reachable = true;
      for (const resolve of app.waiting.splice(0)) resolve();
      await settle();
    },
    refresh: async () => {
      await engine.refreshQueries();
      await settle();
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

// regression: reads-refused-while-out-of-reach-counted-as-failed-loads
test('an app out of reach is not asked again until it can be reached', async () => {
  const device = await openDevice(30_000);
  try {
    device.app.reachable = false;
    await device.refresh();
    await device.pass(1_000);
    const attempts = device.app.attempts;

    for (let minute = 0; minute < 10; minute += 1) await device.pass(30_000);
    expect(device.app.attempts).toBe(attempts);

    device.app.asked.length = 0;
    await device.reach();
    expect(device.app.asked).toEqual(['notes']);
  } finally {
    await device.close();
  }
});
