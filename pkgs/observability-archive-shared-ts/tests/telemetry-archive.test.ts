import { describe, expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import {
  createArchiveMetricSource,
  rollUpHour,
} from '@pkgs/observability-archive-shared-ts/metric-archive';
import {
  counterIncrease,
  gaugeSeries,
  histogramCount,
  total,
} from '@pkgs/observability-archive-shared-ts/metric-query';
import { is, not } from '@pkgs/observability-archive-shared-ts/metric-selector';
import {
  createOtlpArchiveHttp,
  OTLP_ARCHIVE_URLS,
} from '@pkgs/observability-archive-shared-ts/otlp-archive-sink';
import {
  type MetricPoint,
  metricPointsOf,
  metricsDocumentOf,
} from '@pkgs/observability-archive-shared-ts/otlp-metric-points';
import { readHourDocuments } from '@pkgs/observability-archive-shared-ts/telemetry-archive';
import {
  HOUR_MS,
  hourPrefix,
  hoursCovering,
  rawKey,
  rollupKey,
} from '@pkgs/observability-archive-shared-ts/telemetry-archive-keys';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;
const ENV = 'production';

function attr(key: string, value: string) {
  return { key, value: { stringValue: value } };
}

function nanos(ms: number): string {
  return `${String(ms)}000000`;
}

function counterDoc(
  name: string,
  atMs: number,
  value: number,
  options: {
    readonly startMs?: number;
    readonly delta?: boolean;
    readonly outcome?: string;
  } = {}
) {
  return {
    resourceMetrics: [
      {
        resource: { attributes: [attr('deployment.environment.name', ENV)] },
        scopeMetrics: [
          {
            metrics: [
              {
                name,
                sum: {
                  isMonotonic: true,
                  aggregationTemporality: options.delta === true ? 1 : 2,
                  dataPoints: [
                    {
                      attributes: [
                        attr('app.outcome', options.outcome ?? 'good'),
                      ],
                      startTimeUnixNano: nanos(options.startMs ?? T0 - HOUR_MS),
                      timeUnixNano: nanos(atMs),
                      asInt: String(value),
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
    const documents = await readHourDocuments(store, ENV, 'metrics', T0);
    expect(documents).toEqual([JSON.parse(body)]);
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

  test('a series that starts inside the window counts from zero', () => {
    const points = metricPointsOf(
      counterDoc('app.target', T0 + 20 * MIN, 4, { startMs: T0 + 15 * MIN })
    );
    expect(
      total(counterIncrease(points, good, { fromMs: T0, toMs: T0 + HOUR_MS }))
    ).toBe(4);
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

describe('hourly rollups', () => {
  test('a rollup document reads back as the same points', () => {
    const points = rollUpHour(
      [
        counterDoc('app.target', T0 + MIN, 1),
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
    expect(points).toHaveLength(2);
    expect(metricPointsOf(metricsDocumentOf(points))).toEqual(points);
  });

  test('windows of whole hours answer the same from rollups as from raw documents', async () => {
    const store = new ObjectStoreImplInMemory();
    let n = 0;
    let at = T0;
    const send = async (document: unknown) => {
      const sink = createOtlpArchiveHttp({
        store,
        environment: ENV,
        now: () => at,
        id: () => `id${String(++n)}`,
      });
      await sink.fetch(OTLP_ARCHIVE_URLS.metrics, {
        method: 'POST',
        body: JSON.stringify(document),
      });
    };
    for (let minute = 0; minute < 180; minute += 10) {
      at = T0 + minute * MIN;
      await send(counterDoc('app.target', at, minute));
    }
    const window = { fromMs: T0, toMs: T0 + 3 * HOUR_MS };
    const ask = async (now: number, compact: boolean) =>
      total(
        counterIncrease(
          await createArchiveMetricSource({
            store,
            environment: ENV,
            now: () => now,
            compact,
          }).points(window, ['app.target']),
          good,
          window
        )
      );
    const raw = await ask(T0 + 3 * HOUR_MS, false);
    const rolled = await ask(T0 + 30 * HOUR_MS, true);
    expect(rolled).toBe(raw);
    expect(await store.head(rollupKey(ENV, T0))).toBe(true);
    expect(await ask(T0 + 30 * HOUR_MS, false)).toBe(raw);
  });
});
