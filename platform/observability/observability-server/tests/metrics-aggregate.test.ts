// @io-wall-ok timers

import { expect, test } from 'bun:test';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import {
  buildAggregateOtlpExport,
  createEmptyAggregateState,
  parseStoredAggregateState,
} from '@pkgs/observability-root-server-ts/metrics-aggregate-export';
import {
  AGGREGATE_INSTANCE_ID,
  ingestOtlpMetricsPayload,
  MAX_AGGREGATE_SERIES,
  type PageHighWaters,
} from '@pkgs/observability-root-server-ts/metrics-aggregate-fold';
import {
  createAggregateMetricExporter,
  createMetricsAggregator,
  flushMetricsAggregateTarget,
  METRICS_INGEST_PATH,
  type MetricsAggregateStorage,
  sendMetricsAggregateRequest,
} from '@pkgs/observability-root-server-ts/metrics-aggregate-handler';

function createMemoryStorage() {
  const store = new Map<string, unknown>();
  const storage: MetricsAggregateStorage = {
    list: async ({ prefix }) =>
      new Map([...store].filter(([key]) => key.startsWith(prefix))),
    delete: async (keys) => {
      for (const key of keys) store.delete(key);
    },
    get: async (key) => store.get(key),
    put: async (entries) => {
      for (const [k, v] of Object.entries(entries)) store.set(k, v);
    },
  };
  return { storage, store };
}

function fakeTimers(): Timers {
  return {
    setTimeout: (fn) => globalThis.setTimeout(fn, 0),
    clearTimeout: () => undefined,
    setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
    clearInterval: () => undefined,
  };
}

function deltaSumPayload(value: number, route = 'sync') {
  return {
    resourceMetrics: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'test-server' } },
          ],
        },
        scopeMetrics: [
          {
            metrics: [
              {
                name: 'http.server.requests',
                unit: '{request}',
                sum: {
                  aggregationTemporality: 1,
                  isMonotonic: true,
                  dataPoints: [
                    {
                      attributes: [
                        {
                          key: 'app.http.route_group',
                          value: { stringValue: route },
                        },
                      ],
                      asDouble: value,
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

function deltaHistogramPayload(route = 'sync') {
  return {
    resourceMetrics: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'test-server' } },
          ],
        },
        scopeMetrics: [
          {
            metrics: [
              {
                name: 'http.server.request.duration',
                unit: 's',
                histogram: {
                  aggregationTemporality: 1,
                  dataPoints: [
                    {
                      attributes: [
                        {
                          key: 'app.http.route_group',
                          value: { stringValue: route },
                        },
                      ],
                      count: '2',
                      sum: 0.75,
                      bucketCounts: ['1', '1', '0'],
                      explicitBounds: [0.2, 1],
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

function cumulativeBrowserSumPayload(pageId: string, value: number) {
  return {
    resourceMetrics: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'test-client' } },
            { key: 'service.instance.id', value: { stringValue: pageId } },
          ],
        },
        scopeMetrics: [
          {
            metrics: [
              {
                name: 'sync.work.outcomes',
                unit: '{outcome}',
                sum: {
                  aggregationTemporality: 2,
                  isMonotonic: true,
                  dataPoints: [
                    {
                      attributes: [
                        { key: 'app.outcome', value: { stringValue: 'ok' } },
                      ],
                      asDouble: value,
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

function gaugePayload(name: string, value: number) {
  return {
    resourceMetrics: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'test-server' } },
          ],
        },
        scopeMetrics: [
          {
            metrics: [
              {
                name,
                unit: 's',
                gauge: {
                  dataPoints: [{ attributes: [], asDouble: value }],
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

test('folds delta sums across isolates into one series with constant instance id', () => {
  const state = createEmptyAggregateState(1_000_000);
  const highWater: PageHighWaters = new Map();
  ingestOtlpMetricsPayload({
    state,
    highWater,
    payload: deltaSumPayload(3),
    nowMs: 1_001_000,
    defaultServiceName: 'test-server',
  });
  ingestOtlpMetricsPayload({
    state,
    highWater,
    payload: deltaSumPayload(4),
    nowMs: 1_002_000,
    defaultServiceName: 'test-server',
  });
  const out = buildAggregateOtlpExport({
    state,
    environment: 'prd',
    nowMs: 1_003_000,
  });
  expect(out.resourceMetrics).toHaveLength(1);
  const res = out.resourceMetrics[0];
  const attrs = isRecord(res?.['resource'])
    ? res['resource']['attributes']
    : [];
  expect(attrs).toContainEqual({
    key: 'service.instance.id',
    value: { stringValue: AGGREGATE_INSTANCE_ID },
  });
  const scopeMetrics = Array.isArray(res?.['scopeMetrics'])
    ? res['scopeMetrics']
    : [];
  const firstScope = isRecord(scopeMetrics[0]) ? scopeMetrics[0] : {};
  const metrics = Array.isArray(firstScope['metrics'])
    ? firstScope['metrics']
    : [];
  const sumMetric =
    isRecord(metrics[0]) && isRecord(metrics[0]['sum'])
      ? metrics[0]['sum']
      : {};
  const points = Array.isArray(sumMetric['dataPoints'])
    ? sumMetric['dataPoints']
    : [];
  expect(points[0]).toMatchObject({ asDouble: 7 });
});

test('tracks per-page cumulative high-water marks so repeated browser flushes do not double count', () => {
  const state = createEmptyAggregateState(1_000_000);
  const highWater: PageHighWaters = new Map();
  const pageA = '11111111-1111-4111-8111-111111111111';
  const pageB = '22222222-2222-4222-8222-222222222222';
  for (const total of [5, 8, 2]) {
    ingestOtlpMetricsPayload({
      state,
      highWater,
      payload: cumulativeBrowserSumPayload(pageA, total),
      nowMs: 1_001_000,
      defaultServiceName: 'test-server',
    });
  }
  ingestOtlpMetricsPayload({
    state,
    highWater,
    payload: cumulativeBrowserSumPayload(pageB, 4),
    nowMs: 1_002_000,
    defaultServiceName: 'test-server',
  });
  const entry = Object.values(state.series)[0];
  expect(entry?.kind).toBe('sum');
  if (entry?.kind === 'sum') expect(entry.value).toBe(14);
});

test('prunes stale gauges after 10 minutes and caps total active series at MAX_AGGREGATE_SERIES', () => {
  const state = createEmptyAggregateState(1_000_000);
  const highWater: PageHighWaters = new Map();
  ingestOtlpMetricsPayload({
    state,
    highWater,
    payload: gaugePayload('outbox.ready.age', 12),
    nowMs: 1_000_000,
    defaultServiceName: 'test-server',
  });
  const freshExport = buildAggregateOtlpExport({
    state,
    environment: 'prd',
    nowMs: 1_500_000,
  });
  expect(freshExport.resourceMetrics).toHaveLength(1);
  const staleExport = buildAggregateOtlpExport({
    state,
    environment: 'prd',
    nowMs: 1_650_000,
  });
  expect(staleExport.resourceMetrics).toHaveLength(0);

  for (let i = 0; i < MAX_AGGREGATE_SERIES + 25; i++) {
    ingestOtlpMetricsPayload({
      state,
      highWater,
      payload: deltaSumPayload(1, `route-${String(i)}`),
      nowMs: 1_700_000,
      defaultServiceName: 'test-server',
    });
  }
  expect(Object.keys(state.series).length).toBe(MAX_AGGREGATE_SERIES);
});

test('persists across handler restarts and exports aggregate delta histograms', async () => {
  const { storage } = createMemoryStorage();
  const sent: string[] = [];
  const now = 2_000_000;
  const handlerConfig = {
    storage,
    defaultServiceName: 'test-server',
    environment: 'prd',
    metricsUrl: 'https://otlp.example/v1/metrics',
    clock: { now: () => now },
    timers: fakeTimers(),
    http: {
      fetch: async (_url: string, init?: RequestInit) => {
        sent.push(String(init?.body ?? ''));
        return new Response(null, { status: 204 });
      },
    },
  };
  const handler = createMetricsAggregator(handlerConfig);
  const exporter = createAggregateMetricExporter((req) => handler.fetch(req));
  expect(typeof exporter.selectAggregationTemporality).toBe('function');

  const encoded = new TextEncoder().encode(
    JSON.stringify(deltaHistogramPayload())
  );
  const ingestRes = await sendMetricsAggregateRequest(
    (req) => handler.fetch(req),
    METRICS_INGEST_PATH,
    encoded.buffer
  );
  expect(ingestRes.status).toBe(204);
  await flushMetricsAggregateTarget({ fetchStub: (req) => handler.fetch(req) });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('"service.instance.id"');
  expect(sent[0]).toContain('"aggregate"');
  expect(sent[0]).toContain('"http.server.request.duration"');

  const restarted = createMetricsAggregator(handlerConfig);
  await flushMetricsAggregateTarget({
    fetchStub: (req) => restarted.fetch(req),
  });
  expect(sent).toHaveLength(2);
  const stored = parseStoredAggregateState(
    await storage.get('metrics:state:v1'),
    now
  );
  expect(Object.keys(stored.series)).toHaveLength(1);
});

test('a flush posts one cumulative OTLP export to the metrics URL', async () => {
  const { storage } = createMemoryStorage();
  const metricsUrl = 'https://collector.test/v1/metrics';
  const posts: { readonly url: string; readonly body: string }[] = [];
  const now = 1_790_000_000_000;
  const handler = createMetricsAggregator({
    storage,
    defaultServiceName: 'test-server',
    environment: 'prd',
    metricsUrl,
    clock: { now: () => now },
    timers: fakeTimers(),
    http: {
      fetch: async (input, init) => {
        posts.push({ url: String(input), body: String(init?.body) });
        return new Response('{}', { status: 200 });
      },
    },
  });
  await sendMetricsAggregateRequest(
    (req) => handler.fetch(req),
    METRICS_INGEST_PATH,
    new TextEncoder().encode(JSON.stringify(deltaHistogramPayload())).buffer
  );
  await flushMetricsAggregateTarget({ fetchStub: (req) => handler.fetch(req) });
  expect(posts.map((post) => post.url)).toEqual([metricsUrl]);
  expect(posts[0]?.body).toContain('"resourceMetrics"');
  expect(posts[0]?.body).toContain('"service.instance.id"');
});

function exportedMetricStarts(
  exported: ReturnType<typeof buildAggregateOtlpExport>
) {
  const firstResource = exported.resourceMetrics[0];
  const scopeMetrics = Array.isArray(firstResource?.['scopeMetrics'])
    ? firstResource['scopeMetrics']
    : [];
  const firstScope = isRecord(scopeMetrics[0]) ? scopeMetrics[0] : {};
  const metrics = Array.isArray(firstScope['metrics'])
    ? firstScope['metrics']
    : [];
  return metrics.map((metric) => {
    if (!isRecord(metric)) return null;
    const block = isRecord(metric['sum'])
      ? metric['sum']
      : isRecord(metric['histogram'])
        ? metric['histogram']
        : undefined;
    const point = Array.isArray(block?.['dataPoints'])
      ? block['dataPoints'][0]
      : undefined;
    const attrs =
      isRecord(point) && Array.isArray(point['attributes'])
        ? point['attributes']
        : [];
    const route = attrs.find(
      (entry) => isRecord(entry) && entry['key'] === 'app.http.route_group'
    );
    const routeVal =
      isRecord(route) && isRecord(route['value'])
        ? route['value']['stringValue']
        : undefined;
    return {
      name: metric['name'],
      route: routeVal,
      start: isRecord(point) ? point['startTimeUnixNano'] : undefined,
    };
  });
}

test('new cumulative series stamp their own creation start time while legacy stored series keep state start time', () => {
  const state = createEmptyAggregateState(1_000_000);
  const highWater: PageHighWaters = new Map();
  const createdAtMs = 1_000_000 + 14 * 24 * 3_600_000;
  for (const [payload, nowMs] of [
    [deltaSumPayload(5, 'sync'), createdAtMs],
    [deltaHistogramPayload('sync'), createdAtMs],
    [deltaSumPayload(2, 'sync'), createdAtMs + 60_000],
  ] as const) {
    ingestOtlpMetricsPayload({
      state,
      highWater,
      payload,
      nowMs,
      defaultServiceName: 'test-server',
    });
  }
  const reloaded = parseStoredAggregateState(
    {
      ...structuredClone(state),
      series: {
        ...structuredClone(state.series),
        legacy: {
          kind: 'sum',
          serviceName: 'test-server',
          name: 'http.server.requests',
          description: '',
          unit: '{request}',
          attributes: { 'app.http.route_group': 'legacy' },
          value: 9,
        },
      },
    },
    createdAtMs + 120_000
  );
  const starts = exportedMetricStarts(
    buildAggregateOtlpExport({
      state: reloaded,
      environment: 'prd',
      nowMs: createdAtMs + 120_000,
    })
  );
  const expectedNewStart = `${String(createdAtMs)}000000`;
  expect(starts).toContainEqual({
    name: 'http.server.requests',
    route: 'sync',
    start: expectedNewStart,
  });
  expect(starts).toContainEqual({
    name: 'http.server.request.duration',
    route: 'sync',
    start: expectedNewStart,
  });
  expect(starts).toContainEqual({
    name: 'http.server.requests',
    route: 'legacy',
    start: state.startTimeUnixNano,
  });
});
