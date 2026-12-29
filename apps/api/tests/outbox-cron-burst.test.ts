import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createNoopMeter,
  type Meter,
  type MetricAttributes,
  metrics,
} from '@opentelemetry/api';
import { defineEvent } from '@platform/observability-shared/event-contract';
import { createEventOutbox } from '@platform/observability-shared/event-outbox';
import { freePostgresPort } from '@platform/postgres-emulates-server/free-port';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import sql from '@platform/sql-shared/sql';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { defineSubServer } from '@product/app-module-shared/server';
import { openRequestDb } from '@product/app-root-server/open-request-db-postgres';
import { drainOutboxOnCron } from '@product/app-root-server/outbox-cron';
import { migrateHarnessPostgres } from '@product/app-shell-server/migrate-harness-postgres';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

const BASE_MS = Date.parse('2026-12-21T18:30:00.000Z');
const MAX_STATEMENTS_PER_CONNECTION = 80;
const BURST_SIZE = 16;

const burstEvent = createEventOutbox(
  defineEvent({
    name: 'test.cron.burst',
    version: 1,
    owner: 'runtime',
    description: 'Synthetic burst event for cron drain regression test.',
    delivery: 'reliable',
    attributes: {},
  })
);

const tracker = {
  recording: false,
  statementsByPid: new Map<number, number>(),
};

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-cron-burst-')),
  onLog: (entry) => {
    if (!tracker.recording) return;
    tracker.statementsByPid.set(
      entry.pid,
      (tracker.statementsByPid.get(entry.pid) ?? 0) + 1
    );
  },
});

afterAll(async () => {
  metrics.disable();
  await pg.stop();
});

const setup = await openRequestDb(pg.url, appPostgresDbScope(), {
  now: () => BASE_MS,
  connections: 1,
});
try {
  if (setup.kind !== 'postgres') throw new Error('expected postgres');
  await migrateHarnessPostgres({
    sqlClient: setup.sqlClient,
    pool: setup.pool,
    now: () => BASE_MS,
  });
} finally {
  await setup.sqlClient.disconnect();
}

async function enqueueEvents(
  ids: readonly string[],
  atMs: number
): Promise<void> {
  const writer = await openRequestDb(pg.url, appPostgresDbScope(), {
    now: () => atMs,
    connections: 1,
  });
  try {
    for (const id of ids) {
      await burstEvent.enqueue(
        {
          tx: writer.sqlClient,
          env: { now: () => new Date(atMs), createId: () => id },
        },
        {
          attributes: {},
          envelope: { id, occurredAtMs: atMs },
        }
      );
    }
  } finally {
    await writer.sqlClient.disconnect();
  }
}

function installQueuedWorkOutcomeMeter(outcomes: string[]): void {
  const noop = createNoopMeter();
  const meter: Meter = {
    createCounter: (name: string) => ({
      add: (_value: number, attributes: MetricAttributes = {}) => {
        if (name !== 'app.service.target') return;
        if (attributes['app.service.target'] !== 'queued-work-starts') return;
        outcomes.push(String(attributes['app.outcome']));
      },
    }),
    createUpDownCounter: noop.createUpDownCounter.bind(noop),
    createGauge: noop.createGauge.bind(noop),
    createHistogram: noop.createHistogram.bind(noop),
    createObservableCounter: noop.createObservableCounter.bind(noop),
    createObservableGauge: noop.createObservableGauge.bind(noop),
    createObservableUpDownCounter:
      noop.createObservableUpDownCounter.bind(noop),
    addBatchObservableCallback: noop.addBatchObservableCallback.bind(noop),
    removeBatchObservableCallback:
      noop.removeBatchObservableCallback.bind(noop),
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
}

function createBurstConsumers(delivered: string[]) {
  return composeSubServers([
    defineSubServer({
      name: 'burst-test',
      registerOutbox: (registry) => {
        registry.register({
          id: 'burst-worker',
          delivery: 'background',
          on: burstEvent.message,
          handler: async (ctx, payload) => {
            await ctx.tx.query(sql<{ ok: number }>`SELECT 1 AS ok`);
            delivered.push(payload.envelope.id);
          },
        });
      },
    }),
  ]).outboxConsumers;
}

test('drainOutboxOnCron drains a full burst and later sweeps while rotating connections within the per-connection budget', async () => {
  const delivered: string[] = [];
  const outcomes: string[] = [];
  installQueuedWorkOutcomeMeter(outcomes);
  await enqueueEvents(
    Array.from({ length: BURST_SIZE }, (_, i) => `burst-${String(i)}`),
    BASE_MS
  );

  let nowMs = BASE_MS;
  let nextId = 0;
  let lateQueued = 0;
  const waits: number[] = [];
  tracker.statementsByPid.clear();
  tracker.recording = true;
  let processed = 0;
  try {
    processed = await drainOutboxOnCron(
      {
        SECRETS_ENV: 'dev',
        DATABASE_URL: pg.url,
        DEPLOYMENT_PROTECTION: 'standard',
      },
      {
        consumers: {
          consumerRegistry: createBurstConsumers(delivered),
          topicMap: {},
        },
        http: { fetch: async () => new Response('{}') },
        clock: { now: () => nowMs },
        createId: () => `gen-${String(++nextId)}`,
        backoff: {
          wait: async (ms) => {
            waits.push(ms);
            nowMs += ms;
            lateQueued += 1;
            tracker.recording = false;
            try {
              await enqueueEvents([`late-${String(lateQueued)}`], nowMs);
            } finally {
              tracker.recording = true;
            }
          },
          random: () => 0,
        },
      }
    );
  } finally {
    tracker.recording = false;
  }

  expect(waits).toEqual([5_000, 5_000, 5_000, 5_000, 5_000, 5_000, 5_000]);
  expect(processed).toBe(BURST_SIZE + lateQueued);
  expect(delivered).toHaveLength(BURST_SIZE + lateQueued);
  expect(outcomes).toEqual(Array(BURST_SIZE + lateQueued).fill('good'));
  expect(tracker.statementsByPid.size).toBeGreaterThan(1);
  expect(Math.max(...tracker.statementsByPid.values())).toBeLessThanOrEqual(
    MAX_STATEMENTS_PER_CONNECTION
  );
}, 30_000);
