import { describe, expect, test } from 'bun:test';
import type { MetricPoint } from '@platform/observability-archive-shared/otlp-metric-points';
import { indicatorCounts } from '@product/infra-observability-server/indicator-counts';
import type { MetricIndicator } from '@product/infra-observability-server/slo-indicators';
import { indicatorFor } from '@product/infra-observability-server/slo-indicators';
import type { Range, Traffic } from './metric-fixtures';
import {
  counter,
  gauge,
  HOUR,
  histogram,
  httpTraffic,
  MINUTE,
} from './metric-fixtures';

const NOW = Date.UTC(2026, 11, 20, 12);
const ENV = 'prd';
const WINDOW = { fromMs: NOW - HOUR, toMs: NOW };
const BEFORE: Range = { fromMs: NOW - 2 * HOUR, toMs: NOW };

function indicator(sli: string): MetricIndicator {
  const found = indicatorFor(sli);
  if (found === undefined) throw new Error(`no indicator ${sli}`);
  return found;
}

function counts(
  sli: string,
  points: readonly MetricPoint[],
  by: readonly string[] = []
) {
  return indicatorCounts({
    points,
    indicator: indicator(sli),
    environment: ENV,
    window: WINDOW,
    by,
  });
}

const traffic = (overrides: Partial<Traffic> = {}): Traffic => ({
  group: 'sync',
  statusClass: '2xx',
  perSecond: 1,
  seconds: 0.08,
  ...overrides,
});

describe('a ratio of counters', () => {
  test('counts good and all events people met within the window, slice by slice', () => {
    const points = httpTraffic(
      ENV,
      [
        traffic(),
        traffic({ statusClass: '5xx', perSecond: 0.5 }),
        traffic({ group: 'session', perSecond: 0.25 }),
        traffic({ group: 'machine', statusClass: '5xx', perSecond: 9 }),
      ],
      BEFORE
    );
    const sliced = counts('people-requests-served', points, [
      'app.http.route_group',
    ]);
    expect(sliced).toEqual([
      {
        labels: { 'app.http.route_group': 'sync' },
        good: 3600,
        total: 5400,
      },
      {
        labels: { 'app.http.route_group': 'session' },
        good: 900,
        total: 900,
      },
    ]);
  });

  test('reads delta counters by summing what each export added', () => {
    const points = httpTraffic(ENV, [traffic({ perSecond: 2 })], {
      ...BEFORE,
      temporality: 'delta',
    });
    expect(counts('people-requests-served', points)).toEqual([
      { labels: {}, good: 7200, total: 7200 },
    ]);
  });

  test('counts a series that started inside the window from zero', () => {
    const points = counter({
      name: 'sync.mutation.replays',
      environment: ENV,
      attributes: { 'app.mutation.outcome': 'failed' },
      perSecond: 1,
      range: { fromMs: NOW - 30 * MINUTE, toMs: NOW },
    });
    expect(counts('changes-saved-first-time', points)).toEqual([
      { labels: {}, good: 0, total: 1800 },
    ]);
  });

  test("never counts another environment's events", () => {
    const points = httpTraffic('dev', [traffic()], BEFORE);
    expect(counts('people-requests-served', points)).toEqual([]);
  });
});

describe('a histogram under a bound', () => {
  const sli = 'saves-and-loads-answered-within-half-a-second';

  test('counts the answers in the buckets at or under the bound', () => {
    const points = [
      ...httpTraffic(ENV, [traffic({ seconds: 0.4 })], BEFORE),
      ...httpTraffic(
        ENV,
        [traffic({ seconds: 0.7, statusClass: '4xx', perSecond: 0.5 })],
        BEFORE
      ),
    ];
    expect(counts(sli, points)).toEqual([
      { labels: {}, good: 3600, total: 5400 },
    ]);
  });

  test('fails loudly when the bound is not a bucket the histogram has', () => {
    const points = histogram({
      name: 'http.server.request.duration',
      environment: ENV,
      attributes: { 'app.http.route_group': 'sync' },
      perSecond: 1,
      seconds: 0.1,
      range: BEFORE,
      bounds: [0.1, 0.3, 1],
    });
    expect(() => counts(sli, points)).toThrow('has no bucket bound at 0.5');
  });
});

describe('a share of samples', () => {
  const run = (name: string, values: readonly number[]) =>
    gauge({
      name: 'synthetic.probe.success',
      environment: ENV,
      attributes: { 'app.probe': name },
      points: values.map((value, i) => ({
        atMs: NOW - (i + 1) * 15 * MINUTE + 1,
        value,
      })),
    });

  test('adds the passing samples and counts every sample, by probe', () => {
    const points = [
      ...run('app-shell', [1, 1, 0, 1]),
      ...run('api-ready', [1, 1, 1, 1]),
      ...run('broker', [0, 0, 0, 0]),
      ...run('app-shell', [0, 0, 0, 0, 0, 0, 0, 0]).slice(4),
    ];
    expect(counts('outside-pings-answered', points, ['app.probe'])).toEqual([
      { labels: { 'app.probe': 'app-shell' }, good: 3, total: 4 },
      { labels: { 'app.probe': 'api-ready' }, good: 4, total: 4 },
    ]);
  });

  test('counts samples at or under a bound as good', () => {
    const points = gauge({
      name: 'outbox.ready.age',
      environment: ENV,
      points: [10, 300, 301, 2000].map((value, i) => ({
        atMs: NOW - i * MINUTE,
        value,
      })),
    });
    expect(
      counts('minutes-with-no-queued-work-stuck-over-five-minutes', points)
    ).toEqual([{ labels: {}, good: 2, total: 4 }]);
  });
});
