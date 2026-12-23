// @io-wall-ok timers

import { expect, test } from 'bun:test';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { AGGREGATE_SERIES_PER_STORED_VALUE } from '@pkgs/observability-root-server-ts/metrics-aggregate-export';
import { MAX_AGGREGATE_SERIES } from '@pkgs/observability-root-server-ts/metrics-aggregate-fold';
import {
  createMetricsAggregator,
  flushMetricsAggregateTarget,
  METRICS_INGEST_PATH,
  type MetricsAggregateStorage,
  sendMetricsAggregateRequest,
} from '@pkgs/observability-root-server-ts/metrics-aggregate-handler';
import {
  EXPERIENCE_TARGET_METRIC,
  SERVICE_TARGET_METRIC,
} from '@pkgs/observability-root-shared-ts/experience-metrics';
import {
  type MetricContract,
  SYNC_TARGET_METRIC,
} from '@pkgs/observability-root-shared-ts/metric-contract';

const LARGEST_STORED_VALUE_BYTES = 2_000_000;

type Attributes = Readonly<Record<string, string>>;

function everySeries(contract: MetricContract): readonly Attributes[] {
  return Object.entries(contract.dimensions).reduce<readonly Attributes[]>(
    (series, [key, values]) =>
      series.flatMap((attributes) =>
        values.map((value) => ({ ...attributes, [key]: value }))
      ),
    [{}]
  );
}

function payload(
  service: string,
  contract: MetricContract,
  series: readonly Attributes[]
) {
  return {
    resourceMetrics: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: service } },
          ],
        },
        scopeMetrics: [
          {
            metrics: [
              {
                name: contract.name,
                description: contract.description,
                unit: contract.unit,
                sum: {
                  aggregationTemporality: 1,
                  isMonotonic: true,
                  dataPoints: series.map((attributes) => ({
                    attributes: Object.entries(attributes).map(
                      ([key, value]) => ({
                        key,
                        value: { stringValue: value },
                      })
                    ),
                    asDouble: 1,
                  })),
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

const timers: Timers = {
  setTimeout: (fn) => globalThis.setTimeout(fn, 0),
  clearTimeout: () => undefined,
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: () => undefined,
};

function bodyText(body: RequestInit['body']): string {
  if (typeof body === 'string') return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body === null || body === undefined) return '';
  throw new Error('unexpected request body type');
}

function harness() {
  const stored = new Map<string>();
  const storage: MetricsAggregateStorage = {
    list: ({ prefix }) =>
      Promise.resolve(
        new Map([...stored].filter(([key]) => key.startsWith(prefix)))
      ),
    delete: (keys) =>
      new Promise<void>((resolve) => {
        for (const key of keys) stored.delete(key);

        resolve();
      }),
    get: (key) => Promise.resolve(stored.get(key)),
    put: (entries) =>
      new Promise<void>((resolve) => {
        for (const [key, value] of Object.entries(entries))
          stored.set(key, structuredClone(value));

        resolve();
      }),
  };
  const sent: string[] = [];
  const warned: string[] = [];
  const start = () => {
    const aggregator = createMetricsAggregator({
      storage,
      defaultServiceName: 'server',
      environment: 'prd',
      metricsUrl: 'https://otlp.example/v1/metrics',
      collectorUser: 'u',
      collectorToken: 't',
      clock: { now: () => 2_000_000 },
      timers,
      http: {
        fetch: (_url: string, init?: RequestInit) =>
          new Promise((resolve) => {
            sent.push(bodyText(init?.body));
            resolve(new Response(null, { status: 204 }));
          }),
      },
      onWarn: (message) => warned.push(message),
    });
    const stub = (request: Request) => aggregator.fetch(request);
    return {
      ingest: async (body: unknown) => {
        await sendMetricsAggregateRequest(
          stub,
          METRICS_INGEST_PATH,
          new TextEncoder().encode(JSON.stringify(body)).buffer
        );
      },
      flush: () => flushMetricsAggregateTarget({ fetchStub: stub }),
    };
  };
  return { start, stored, sent, warned };
}

const lateNotice = {
  'app.service.target': 'notice-delivered',
  'app.outcome': 'good',
};

// regression: metric-aggregate-series-limit-drops-new-promises
test('a promise first counted after every device and speed series is still sent, and survives a restart', async () => {
  const { start, stored, sent, warned } = harness();
  const first = start();
  for (const service of ['web', 'server']) {
    for (const contract of [EXPERIENCE_TARGET_METRIC, SYNC_TARGET_METRIC])
      await first.ingest(payload(service, contract, everySeries(contract)));
  }
  await first.ingest(payload('server', SERVICE_TARGET_METRIC, [lateNotice]));
  await first.flush();
  expect(sent.at(-1)).toContain('notice-delivered');
  expect(warned).toEqual([]);

  expect(stored.size).toBeGreaterThan(1);
  for (const value of stored.values()) {
    expect(JSON.stringify(value).length).toBeLessThan(
      LARGEST_STORED_VALUE_BYTES
    );
  }

  await start().flush();
  expect(sent.at(-1)).toBe(sent.at(-2) ?? '');
});

test('series kept as one stored value by an earlier release are carried over', async () => {
  const { start, stored, sent } = harness();
  stored.set('metrics:state:v1', {
    startTimeUnixNano: '1',
    series: {
      held: {
        kind: 'sum',
        serviceName: 'server',
        name: 'app.service.target',
        description: '',
        unit: '{event}',
        attributes: {
          'app.service.target': 'queued-work-starts',
          'app.outcome': 'good',
        },
        value: 7,
      },
    },
  });
  await start().flush();
  expect(sent.at(-1)).toContain('queued-work-starts');
});

test('a series left out because the limit is reached is reported', async () => {
  const { start, warned } = harness();
  const aggregator = start();
  await aggregator.ingest(
    payload(
      'server',
      SERVICE_TARGET_METRIC,
      Array.from(
        { length: MAX_AGGREGATE_SERIES + AGGREGATE_SERIES_PER_STORED_VALUE },
        (_, i) => ({ route: String(i) })
      )
    )
  );
  await aggregator.flush();
  expect(warned).toEqual(['metrics aggregate series limit reached']);
});
