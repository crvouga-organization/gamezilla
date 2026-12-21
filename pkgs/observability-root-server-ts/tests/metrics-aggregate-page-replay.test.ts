// @io-wall-ok timers

import { expect, test } from 'bun:test';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { parseStoredAggregateState } from '@pkgs/observability-root-server-ts/metrics-aggregate-export';
import {
  createMetricsAggregator,
  flushMetricsAggregateTarget,
  METRICS_INGEST_PATH,
  type MetricsAggregateStorage,
  sendMetricsAggregateRequest,
} from '@pkgs/observability-root-server-ts/metrics-aggregate-handler';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const PAGE = '11111111-1111-4111-8111-111111111111';
const OTHER_PAGE = '22222222-2222-4222-8222-222222222222';

const timers: Timers = {
  setTimeout: (fn) => globalThis.setTimeout(fn, 0),
  clearTimeout: () => undefined,
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: () => undefined,
};

function pageTotals(loads: number, page: string) {
  return {
    resourceMetrics: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'web' } },
            { key: 'service.instance.id', value: { stringValue: page } },
          ],
        },
        scopeMetrics: [
          {
            metrics: [
              {
                name: 'sync.work.target',
                sum: {
                  aggregationTemporality: 2,
                  isMonotonic: true,
                  dataPoints: [{ attributes: [], asDouble: loads }],
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

function memoryAggregateStorage(
  stored: Map<string, unknown>
): MetricsAggregateStorage {
  return {
    get: (key) => Promise.resolve(structuredClone(stored.get(key))),
    put: (entries) => {
      for (const [key, value] of Object.entries(entries))
        stored.set(key, structuredClone(value));
      return Promise.resolve();
    },
    list: ({ prefix }) =>
      Promise.resolve(
        new Map([...stored].filter(([key]) => key.startsWith(prefix)))
      ),
    delete: (keys) => {
      for (const key of keys) stored.delete(key);
      return Promise.resolve();
    },
  };
}

function harness() {
  const stored = new Map<string, unknown>();
  const storage = memoryAggregateStorage(stored);
  let now = 1_000_000;
  const start = () => {
    const aggregator = createMetricsAggregator({
      storage,
      defaultServiceName: 'server',
      environment: 'prd',
      metricsUrl: 'https://otlp.example/v1/metrics',
      collectorUser: 'u',
      collectorToken: 't',
      clock: { now: () => now },
      timers,
      http: {
        fetch: () =>
          new Promise((resolve) => {
            resolve(new Response(null, { status: 204 }));
          }),
      },
    });
    const stub = (request: Request) => aggregator.fetch(request);
    return {
      ingest: async (loads: number, page = PAGE) => {
        await sendMetricsAggregateRequest(
          stub,
          METRICS_INGEST_PATH,
          new TextEncoder().encode(JSON.stringify(pageTotals(loads, page)))
            .buffer
        );
      },
      flush: () => flushMetricsAggregateTarget({ fetchStub: stub }),
    };
  };
  return {
    start,
    wait: (ms: number) => {
      now += ms;
    },
    counted: () => {
      const state = parseStoredAggregateState(
        stored.get('metrics:state:v1'),
        now
      );
      return Object.values(state.series).map((series) =>
        series.kind === 'sum' ? series.value : null
      );
    },
    pageKeys: () => [...stored.keys()].filter((key) => key.includes(PAGE)),
  };
}

// regression: page-totals-counted-again-after-aggregator-restart
test('a page that sends its totals again after the app restarts is counted once', async () => {
  const app = harness();
  const before = app.start();
  await before.ingest(49);
  await before.flush();

  const after = app.start();
  await after.ingest(49);
  await after.ingest(52);
  await after.flush();

  expect(app.counted()).toEqual([52]);
});

test('a total received just before the app restarts is not lost', async () => {
  const app = harness();
  await app.start().ingest(49);

  await app.start().flush();

  expect(app.counted()).toEqual([49]);
});

test('a page that slept for a day is counted once when it comes back', async () => {
  const app = harness();
  const running = app.start();
  await running.ingest(49);
  await running.flush();

  app.wait(DAY_MS);
  await running.ingest(1, OTHER_PAGE);
  await running.ingest(49);
  await running.flush();

  expect(app.counted()).toEqual([50]);
});

test('a page silent for a month is forgotten, and one heard from today is kept', async () => {
  const app = harness();
  await app.start().ingest(49);

  app.wait(29 * DAY_MS);
  await app.start().flush();
  expect(app.pageKeys()).not.toEqual([]);

  app.wait(DAY_MS + MINUTE_MS);
  await app.start().flush();
  expect(app.pageKeys()).toEqual([]);
});
