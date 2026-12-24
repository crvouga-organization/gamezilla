import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import type { TimeWindow } from './metric-selector';
import type {
  CounterPoint,
  HistogramPoint,
  MetricPoint,
} from './otlp-metric-points';
import {
  metricPointsOf,
  metricsDocumentOf,
  rollupScopeVersion,
  seriesKey,
} from './otlp-metric-points';
import {
  mapLimited,
  readHourDocuments,
  readJsonObject,
} from './telemetry-archive';
import { HOUR_MS, hoursCovering, rollupKey } from './telemetry-archive-keys';

export type MetricSource = {
  points(
    window: TimeWindow,
    names: readonly string[]
  ): Promise<readonly MetricPoint[]>;
};

export const ROLLUP_AFTER_MS = 2 * HOUR_MS;

export const LOOKBACK_MS = HOUR_MS;

export const ROLLUP_SCOPE_VERSION = '2';

type CumulativeSpan = {
  first: CounterPoint | HistogramPoint;
  last: CounterPoint | HistogramPoint;
};

function cumulativeTotal(point: CounterPoint | HistogramPoint): number {
  return point.kind === 'counter' ? point.value : point.count;
}

function recordCumulative(
  cumulative: Map<string, CumulativeSpan>,
  point: CounterPoint | HistogramPoint
): void {
  const key = `${seriesKey(point)}\u0000${String(point.startMs)}`;
  const found = cumulative.get(key);
  if (found === undefined) {
    cumulative.set(key, { first: point, last: point });
    return;
  }
  const total = cumulativeTotal(point);
  if (
    point.atMs < found.first.atMs ||
    (point.atMs === found.first.atMs && total < cumulativeTotal(found.first))
  ) {
    found.first = point;
  }
  if (
    point.atMs > found.last.atMs ||
    (point.atMs === found.last.atMs && total > cumulativeTotal(found.last))
  ) {
    found.last = point;
  }
}

export function rollUpHour(
  points: readonly MetricPoint[]
): readonly MetricPoint[] {
  const out: MetricPoint[] = [];
  const cumulative = new Map<string, CumulativeSpan>();
  const delta = new Map<string, CounterPoint | HistogramPoint>();
  for (const point of points) {
    if (point.kind === 'gauge') {
      out.push(point);
      continue;
    }
    if (point.temporality === 'cumulative') {
      recordCumulative(cumulative, point);
      continue;
    }
    const key = seriesKey(point);
    const found = delta.get(key);
    delta.set(key, found === undefined ? point : addDelta(found, point));
  }
  const cumulativePoints: (CounterPoint | HistogramPoint)[] = [];
  for (const { first, last } of cumulative.values()) {
    cumulativePoints.push(first);
    if (first !== last) cumulativePoints.push(last);
  }
  return [...out, ...cumulativePoints, ...delta.values()];
}

function addDelta<P extends CounterPoint | HistogramPoint>(a: P, b: P): P {
  const startMs = Math.min(a.startMs, b.startMs);
  const atMs = Math.max(a.atMs, b.atMs);
  if (a.kind === 'counter' && b.kind === 'counter')
    return { ...a, startMs, atMs, value: a.value + b.value };
  if (a.kind === 'histogram' && b.kind === 'histogram') {
    const sameBounds =
      a.bounds.length === b.bounds.length &&
      a.bounds.every((bound, index) => bound === b.bounds[index]);
    assert.ok(
      sameBounds,
      `delta histogram ${a.name} changed bucket bounds within an hour`
    );
    return {
      ...a,
      startMs,
      atMs,
      count: a.count + b.count,
      sum: a.sum + b.sum,
      counts: a.counts.map((count, index) => count + (b.counts[index] ?? 0)),
    };
  }
  return a;
}

export type ArchiveMetricSourceOptions = {
  readonly store: ObjectStore;
  readonly environment: string;
  readonly now: () => number;
  readonly compact: boolean;
};

export function createArchiveMetricSource(
  options: ArchiveMetricSourceOptions
): MetricSource {
  const hours = new Map<number, Promise<readonly MetricPoint[]>>();
  const rawHour = async (atMs: number): Promise<readonly MetricPoint[]> => {
    const documents = await readHourDocuments(
      options.store,
      options.environment,
      'metrics',
      atMs
    );
    return documents.flatMap((document) => metricPointsOf(document));
  };
  const closedHour = async (atMs: number): Promise<readonly MetricPoint[]> => {
    const key = rollupKey(options.environment, atMs);
    const rolled = await readJsonObject(options.store, key);
    if (
      rolled !== null &&
      rollupScopeVersion(rolled) === ROLLUP_SCOPE_VERSION
    ) {
      return metricPointsOf(rolled);
    }
    const raw = await rawHour(atMs);
    if (raw.length === 0 && rolled !== null) return metricPointsOf(rolled);
    const points = rollUpHour(raw);
    if (options.compact && points.length > 0) {
      await options.store.put(
        key,
        new TextEncoder().encode(
          JSON.stringify(
            metricsDocumentOf(points, { scopeVersion: ROLLUP_SCOPE_VERSION })
          )
        ),
        'application/json'
      );
    }
    return points;
  };
  const hour = (atMs: number): Promise<readonly MetricPoint[]> => {
    const closed = atMs + HOUR_MS <= options.now() - ROLLUP_AFTER_MS;
    if (!closed) return rawHour(atMs);
    const found = hours.get(atMs);
    if (found !== undefined) return found;
    const loading = closedHour(atMs);
    hours.set(atMs, loading);
    return loading;
  };
  return {
    async points(window, names) {
      const wanted = new Set(names);
      const loaded = await mapLimited(
        hoursCovering(window.fromMs - LOOKBACK_MS, window.toMs),
        16,
        hour
      );
      return loaded.flat().filter((point) => wanted.has(point.name));
    },
  };
}

export function staticMetricSource(
  points: readonly MetricPoint[]
): MetricSource {
  return {
    points: async (_window, names) => {
      const wanted = new Set(names);
      return points.filter((point) => wanted.has(point.name));
    },
  };
}
