import { describe, expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  createArchiveMetricSource,
  ROLLUP_SCOPE_VERSION,
  rollUpHour,
} from '@platform/observability-archive-shared/metric-archive';
import {
  counterIncrease,
  gaugeSeries,
  histogramCount,
  total,
} from '@platform/observability-archive-shared/metric-query';
import {
  is,
  not,
} from '@platform/observability-archive-shared/metric-selector';
import {
  createOtlpArchiveHttp,
  OTLP_ARCHIVE_URLS,
} from '@platform/observability-archive-shared/otlp-archive-sink';
import {
  type MetricPoint,
  metricPointsOf,
  metricsDocumentOf,
  rollupScopeVersion,
} from '@platform/observability-archive-shared/otlp-metric-points';
import {
  readHourKeys,
  readJsonObject,
} from '@platform/observability-archive-shared/telemetry-archive';
import {
  HOUR_MS,
  hourPrefix,
  hoursCovering,
  rawKey,
  rollupKey,
} from '@platform/observability-archive-shared/telemetry-archive-keys';
import {
  attr,
  counterDoc,
  createArchiveWriter,
  ENV,
  MIN,
  nanos,
  T0,
} from './metric-documents';

const good = { name: 'app.target', where: [is('app.outcome', 'good')] };

describe('archive layout', () => {
  test('keys sort by environment, signal and UTC hour', () => {
    expect(hourPrefix(ENV, 'traces', T0 + 5 * MIN)).toBe(
      'telemetry/production/traces/2026/12/01/10/'
    );
    expect(
      rawKey({ environment: ENV, signal: 'logs', atMs: T0, id: 'a1' })
    ).toBe(`telemetry/production/logs/2026/12/01/10/${String(T0)}-a1.json`);
    expect(rollupKey(ENV, T0 + 59 * MIN)).toBe(
      'telemetry/production/metrics-hourly/2026/12/01/10.json'
    );
    expect(hoursCovering(T0 + MIN, T0 + 2 * HOUR_MS)).toEqual([
      T0,
      T0 + HOUR_MS,
      T0 + 2 * HOUR_MS,
    ]);
  });

  test('environment names cannot escape the prefix', () => {
    expect(() => hourPrefix('../x', 'traces', T0)).toThrow();
    expect(() => hourPrefix('', 'traces', T0)).toThrow();
  });
});

describe('archive sink', () => {
  test('stores each OTLP export request unchanged and answers OTLP success', async () => {
    const store = new ObjectStoreImplInMemory();
    let n = 0;
    const http = createOtlpArchiveHttp({
      store,
      environment: ENV,
      now: () => T0 + MIN,
      id: () => `id${String(++n)}`,
    });
    const body = JSON.stringify(counterDoc('app.target', T0, 3));
    const response = await http.fetch(OTLP_ARCHIVE_URLS.metrics, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    const keys = await readHourKeys(store, ENV, 'metrics', T0);
    expect(
      await Promise.all(keys.map((key) => readJsonObject(store, key)))
    ).toEqual([JSON.parse(body)]);
  });

  test('other URLs go to the fallback or are refused', async () => {
    const store = new ObjectStoreImplInMemory();
    const http = createOtlpArchiveHttp({
      store,
      environment: ENV,
      now: () => T0,
      id: () => 'x',
    });
    expect((await http.fetch('https://example.test/v1/traces')).status).toBe(
      404
    );
    const routed = createOtlpArchiveHttp({
      store,
      environment: ENV,
      now: () => T0,
      id: () => 'x',
      fallback: { fetch: async () => new Response('elsewhere') },
    });
    expect(
      await (await routed.fetch('https://example.test/v1/traces')).text()
    ).toBe('elsewhere');
  });
});

describe('counter questions', () => {
  test('a cumulative counter grows by its last value minus the last value before the window', () => {
    const points = [
      counterDoc('app.target', T0, 10),
      counterDoc('app.target', T0 + 10 * MIN, 14),
      counterDoc('app.target', T0 + 20 * MIN, 20),
      counterDoc('app.target', T0 + 20 * MIN, 5, { outcome: 'bad' }),
    ].flatMap(metricPointsOf);
    const window = { fromMs: T0 + 5 * MIN, toMs: T0 + 30 * MIN };
    expect(total(counterIncrease(points, good, window))).toBe(10);
    expect(
      total(
        counterIncrease(
          points,
          { name: 'app.target', where: [not('app.outcome', 'good')] },
          window
        )
      )
    ).toBe(0);
  });

  test('a series that starts at or inside the window counts from zero', () => {
    const inside = metricPointsOf(
      counterDoc('app.target', T0 + 20 * MIN, 4, { startMs: T0 + 15 * MIN })
    );
    expect(
      total(counterIncrease(inside, good, { fromMs: T0, toMs: T0 + HOUR_MS }))
    ).toBe(4);
    const atBoundary = metricPointsOf(
      counterDoc('app.target', T0 + 20 * MIN, 6, { startMs: T0 })
    );
    expect(
      total(
        counterIncrease(atBoundary, good, { fromMs: T0, toMs: T0 + HOUR_MS })
      )
    ).toBe(6);
  });

  test('delta counters add up their points and group by labels', () => {
    const points = [
      counterDoc('app.target', T0 + MIN, 2, { delta: true }),
      counterDoc('app.target', T0 + 2 * MIN, 3, { delta: true }),
      counterDoc('app.target', T0 + 2 * MIN, 1, {
        delta: true,
        outcome: 'bad',
      }),
    ].flatMap(metricPointsOf);
    expect(
      counterIncrease(
        points,
        { name: 'app.target', where: [] },
        { fromMs: T0, toMs: T0 + HOUR_MS },
        ['app.outcome']
      )
    ).toEqual([
      { labels: { 'app.outcome': 'good' }, value: 5 },
      { labels: { 'app.outcome': 'bad' }, value: 1 },
    ]);
  });
});

describe('histogram and gauge questions', () => {
  test('a histogram counts observations at or below a bucket bound', () => {
    const point = (atMs: number, counts: number[]): MetricPoint => ({
      kind: 'histogram',
      name: 'http.server.request.duration',
      attributes: {},
      temporality: 'cumulative',
      startMs: T0 - HOUR_MS,
      atMs,
      count: counts.reduce((a, b) => a + b, 0),
      sum: 0,
      bounds: [0.1, 0.5, 1],
      counts,
    });
    const points = [point(T0, [1, 1, 0, 0]), point(T0 + MIN, [5, 2, 1, 1])];
    const selector = { name: 'http.server.request.duration', where: [] };
    const window = { fromMs: T0, toMs: T0 + HOUR_MS };
    expect(
      total(histogramCount(points, selector, window, { under: 0.5 }))
    ).toBe(5);
    expect(total(histogramCount(points, selector, window))).toBe(7);
    expect(() =>
      histogramCount(points, selector, window, { under: 0.25 })
    ).toThrow(/no bucket bound/);
  });

  test('gauge samples come back per series in time order', () => {
    const gauge = (atMs: number, value: number): MetricPoint => ({
      kind: 'gauge',
      name: 'synthetic.check.result',
      attributes: { 'app.synthetic.check': 'sign-in' },
      atMs,
      value,
    });
    const series = gaugeSeries(
      [gauge(T0 + 2 * MIN, 0), gauge(T0 + MIN, 1), gauge(T0 - MIN, 1)],
      { name: 'synthetic.check.result', where: [] },
      { fromMs: T0, toMs: T0 + HOUR_MS }
    );
    expect(series).toEqual([
      {
        labels: { 'app.synthetic.check': 'sign-in' },
        points: [
          { atMs: T0 + MIN, value: 1 },
          { atMs: T0 + 2 * MIN, value: 0 },
        ],
      },
    ]);
  });
});

function histDoc(atMs: number, startMs: number, counts: number[]) {
  return {
    resourceMetrics: [
      {
        resource: { attributes: [attr('deployment.environment.name', ENV)] },
        scopeMetrics: [
          {
            metrics: [
              {
                name: 'http.server.request.duration',
                histogram: {
                  aggregationTemporality: 2,
                  dataPoints: [
                    {
                      attributes: [attr('app.http.route_group', 'sync')],
                      startTimeUnixNano: nanos(startMs),
                      timeUnixNano: nanos(atMs),
                      count: counts.reduce((sum, count) => sum + count, 0),
                      sum: 1,
                      explicitBounds: [0.25, 0.5],
                      bucketCounts: counts,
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

async function askArchiveIncrease(
  store: ObjectStoreImplInMemory,
  window: { readonly fromMs: number; readonly toMs: number },
  now: number,
  compact: boolean
): Promise<number> {
  const source = createArchiveMetricSource({
    store,
    environment: ENV,
    now: () => now,
    compact,
  });
  return total(
    counterIncrease(await source.points(window, ['app.target']), good, window)
  );
}

describe('hourly rollups', () => {
  test('a rollup document compacts interior cumulative samples while keeping hour boundaries', () => {
    const points = rollUpHour(
      [
        counterDoc('app.target', T0 + MIN, 1),
        counterDoc('app.target', T0 + 15 * MIN, 5),
        counterDoc('app.target', T0 + 30 * MIN, 9),
        counterDoc('app.target', T0 + 2 * MIN, 2, {
          delta: true,
          outcome: 'bad',
        }),
        counterDoc('app.target', T0 + 3 * MIN, 3, {
          delta: true,
          outcome: 'bad',
        }),
      ].flatMap(metricPointsOf)
    );
    expect(points).toHaveLength(3);
    expect(
      points.flatMap((point) =>
        point.kind === 'counter' && point.temporality === 'cumulative'
          ? [{ atMs: point.atMs, value: point.value }]
          : []
      )
    ).toEqual([
      { atMs: T0 + MIN, value: 1 },
      { atMs: T0 + 30 * MIN, value: 9 },
    ]);
    expect(metricPointsOf(metricsDocumentOf(points))).toEqual(points);
  });

  test('windows of whole hours answer the same from rollups as from unrolled raw documents', async () => {
    const store = new ObjectStoreImplInMemory();
    const write = createArchiveWriter(store);
    for (let minute = 0; minute < 180; minute += 10) {
      const at = T0 + minute * MIN;
      await write(at, counterDoc('app.target', at, minute));
    }
    const window = { fromMs: T0, toMs: T0 + 3 * HOUR_MS };
    const ask = (now: number, compact: boolean) =>
      askArchiveIncrease(store, window, now, compact);
    const raw = await ask(T0 + 2 * HOUR_MS, false);
    const rolled = await ask(T0 + 30 * HOUR_MS, true);
    expect(raw).toBe(170);
    expect(rolled).toBe(raw);
    expect(await store.head(rollupKey(ENV, T0))).toBe(true);
    expect(
      rollupScopeVersion(await readJsonObject(store, rollupKey(ENV, T0)))
    ).toBe(ROLLUP_SCOPE_VERSION);
    expect(await ask(T0 + 30 * HOUR_MS, false)).toBe(raw);
  });
});

async function seedFirstArchivedHourWithStaleV1Rollup(
  store: ObjectStoreImplInMemory,
  olderStart: number
) {
  const write = createArchiveWriter(store);
  await write(
    T0 + 20 * MIN,
    counterDoc('app.target', T0 + 20 * MIN, 1000, { startMs: olderStart })
  );
  await write(
    T0 + 40 * MIN,
    counterDoc('app.target', T0 + 40 * MIN, 1012, { startMs: olderStart })
  );
  await write(T0 + 20 * MIN, histDoc(T0 + 20 * MIN, olderStart, [10, 0, 0]));
  await write(T0 + 40 * MIN, histDoc(T0 + 40 * MIN, olderStart, [14, 1, 0]));
  await write(
    T0 + 4 * HOUR_MS,
    counterDoc('app.target', T0 + 4 * HOUR_MS, 1012, { startMs: olderStart })
  );
  await write(
    T0 + 4 * HOUR_MS,
    histDoc(T0 + 4 * HOUR_MS, olderStart, [14, 1, 0])
  );
  const staleV1 = metricsDocumentOf(
    [
      counterDoc('app.target', T0 + 40 * MIN, 1012, { startMs: olderStart }),
      histDoc(T0 + 40 * MIN, olderStart, [14, 1, 0]),
    ].flatMap(metricPointsOf)
  );
  await store.put(
    rollupKey(ENV, T0),
    new TextEncoder().encode(JSON.stringify(staleV1)),
    'application/json'
  );
}

describe('hourly rollup upgrades', () => {
  test('cumulative activity in the first archived hour survives rollup and upgrades stale v1 rollups', async () => {
    const store = new ObjectStoreImplInMemory();
    await seedFirstArchivedHourWithStaleV1Rollup(store, T0 - 14 * 24 * HOUR_MS);
    const window = { fromMs: T0 - 7 * 24 * HOUR_MS, toMs: T0 + 5 * HOUR_MS };
    const source = createArchiveMetricSource({
      store,
      environment: ENV,
      now: () => T0 + 5 * HOUR_MS,
      compact: true,
    });
    const points = await source.points(window, [
      'app.target',
      'http.server.request.duration',
    ]);
    const hist = { name: 'http.server.request.duration', where: [] };
    expect(total(counterIncrease(points, good, window))).toBe(12);
    expect(total(histogramCount(points, hist, window, { under: 0.25 }))).toBe(
      4
    );
    expect(total(histogramCount(points, hist, window))).toBe(5);
    expect(
      rollupScopeVersion(await readJsonObject(store, rollupKey(ENV, T0)))
    ).toBe(ROLLUP_SCOPE_VERSION);
  });

  test('falls back to a legacy v1 rollup when raw documents for that hour have expired', async () => {
    const store = new ObjectStoreImplInMemory();
    const legacy = metricsDocumentOf(
      metricPointsOf(counterDoc('app.target', T0 + 50 * MIN, 42))
    );
    await store.put(
      rollupKey(ENV, T0),
      new TextEncoder().encode(JSON.stringify(legacy)),
      'application/json'
    );
    const source = createArchiveMetricSource({
      store,
      environment: ENV,
      now: () => T0 + 40 * 24 * HOUR_MS,
      compact: true,
    });
    const points = await source.points({ fromMs: T0, toMs: T0 + HOUR_MS }, [
      'app.target',
    ]);
    expect(points).toHaveLength(1);
    expect(points[0]?.kind === 'counter' ? points[0].value : null).toBe(42);
  });
});

test('a corrupt raw document is skipped instead of failing the whole query', async () => {
  const store = new ObjectStoreImplInMemory();
  await store.put(
    rawKey({
      environment: ENV,
      signal: 'metrics',
      atMs: T0 + MIN,
      id: 'bad',
    }),
    new TextEncoder().encode('not json'),
    'application/json'
  );
  await store.put(
    rawKey({
      environment: ENV,
      signal: 'metrics',
      atMs: T0 + MIN,
      id: 'good',
    }),
    new TextEncoder().encode(
      JSON.stringify(counterDoc('app.target', T0 + MIN, 7))
    ),
    'application/json'
  );
  const source = createArchiveMetricSource({
    store,
    environment: ENV,
    now: () => T0 + 2 * HOUR_MS,
    compact: false,
  });
  const points = await source.points({ fromMs: T0, toMs: T0 + HOUR_MS }, [
    'app.target',
  ]);
  expect(points).toHaveLength(1);
  expect(points[0]?.kind === 'counter' ? points[0].value : null).toBe(7);
});

test('compaction refuses to persist an incomplete hour', async () => {
  const store = new ObjectStoreImplInMemory();
  await store.put(
    rawKey({
      environment: ENV,
      signal: 'metrics',
      atMs: T0 + MIN,
      id: 'bad',
    }),
    new TextEncoder().encode('not json'),
    'application/json'
  );
  const source = createArchiveMetricSource({
    store,
    environment: ENV,
    now: () => T0 + 3 * HOUR_MS,
    compact: true,
  });
  await expect(
    source.points({ fromMs: T0, toMs: T0 + HOUR_MS }, ['app.target'])
  ).rejects.toThrow(/not JSON/);
});

test('delta histograms whose bucket bounds change within an hour roll up separately', () => {
  const point = (
    bounds: readonly number[],
    counts: readonly number[]
  ): MetricPoint => ({
    kind: 'histogram',
    name: 'http.server.request.duration',
    attributes: {},
    temporality: 'delta',
    startMs: T0,
    atMs: T0 + MIN,
    count: counts.reduce((sum, count) => sum + count, 0),
    sum: 1,
    bounds,
    counts,
  });
  const rolled = rollUpHour([
    point([0.25, 0.5], [1, 0, 0]),
    point([0.1, 0.5], [2, 0, 0]),
  ]);
  expect(rolled).toHaveLength(2);
});
