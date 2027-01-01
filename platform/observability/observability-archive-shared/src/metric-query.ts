import {
  type MetricSelector,
  selects,
  type TimeWindow,
} from './metric-selector';
import type {
  CounterPoint,
  HistogramPoint,
  MetricAttributes,
  MetricPoint,
} from './otlp-metric-points';
import { seriesKey } from './otlp-metric-points';

export type LabeledValue = {
  readonly labels: MetricAttributes;
  readonly value: number;
};

type SeriesPoint = { readonly atMs: number; readonly value: number };

export type LabeledSeries = {
  readonly labels: MetricAttributes;
  readonly points: readonly SeriesPoint[];
};

function labelsBy(
  attributes: MetricAttributes,
  by: readonly string[]
): MetricAttributes {
  const out: Record<string, string> = {};
  for (const key of by) out[key] = attributes[key] ?? '';
  return out;
}

function labelKey(labels: MetricAttributes): string {
  return Object.keys(labels)
    .sort()
    .map((key) => `${key}=${labels[key] ?? ''}`)
    .join('\u0000');
}

class Groups {
  private readonly values = new Map<string, LabeledValue>();

  add(labels: MetricAttributes, value: number): void {
    const key = labelKey(labels);
    const found = this.values.get(key);
    this.values.set(key, {
      labels,
      value: (found?.value ?? 0) + value,
    });
  }

  list(): readonly LabeledValue[] {
    return [...this.values.values()];
  }
}

function inWindow(atMs: number, window: TimeWindow): boolean {
  return atMs > window.fromMs && atMs <= window.toMs;
}

type Accumulating = CounterPoint | HistogramPoint;

function totalOf(point: Accumulating): number {
  return point.kind === 'counter' ? point.value : point.count;
}

function segments<P extends Accumulating>(
  points: readonly P[]
): ReadonlyMap<string, P[]> {
  const out = new Map<string, P[]>();
  for (const point of points) {
    const key = `${seriesKey(point)}\u0000${point.temporality}\u0000${point.temporality === 'cumulative' ? String(point.startMs) : ''}`;
    const list = out.get(key) ?? [];
    list.push(point);
    out.set(key, list);
  }
  for (const list of out.values())
    list.sort((a, b) => a.atMs - b.atMs || totalOf(a) - totalOf(b));
  return out;
}

function growth<P extends Accumulating>(
  points: readonly P[],
  window: TimeWindow,
  amount: (point: P) => number
): readonly { readonly point: P; readonly value: number }[] {
  const out: { point: P; value: number }[] = [];
  for (const list of segments(points).values()) {
    const inside = list.filter((point) => inWindow(point.atMs, window));
    const first = inside[0];
    const last = inside.at(-1);
    if (first === undefined || last === undefined) continue;
    if (last.temporality === 'delta') {
      out.push({
        point: last,
        value: inside.reduce((total, point) => total + amount(point), 0),
      });
      continue;
    }
    const before = list.filter((point) => point.atMs <= window.fromMs).at(-1);
    const base =
      before !== undefined
        ? amount(before)
        : last.startMs >= window.fromMs
          ? 0
          : amount(first);
    out.push({ point: last, value: Math.max(0, amount(last) - base) });
  }
  return out;
}

function picked<K extends MetricPoint['kind']>(
  points: readonly MetricPoint[],
  selector: MetricSelector,
  kind: K
): readonly Extract<MetricPoint, { kind: K }>[] {
  return points.filter(
    (point): point is Extract<MetricPoint, { kind: K }> =>
      point.kind === kind && selects(point, selector)
  );
}

export function counterIncrease(
  points: readonly MetricPoint[],
  selector: MetricSelector,
  window: TimeWindow,
  by: readonly string[] = []
): readonly LabeledValue[] {
  const groups = new Groups();
  for (const { point, value } of growth(
    picked(points, selector, 'counter'),
    window,
    (p) => p.value
  ))
    groups.add(labelsBy(point.attributes, by), value);
  return groups.list();
}

function countUnder(point: HistogramPoint, under: number | null): number {
  if (under === null) return point.count;
  // Production exporters may emit bucket bounds that do not include the
  // SLO threshold exactly. Use the largest bound at or below the
  // threshold instead of throwing, so one archive shape cannot fail
  // the whole alert evaluation.
  let index = -1;
  for (const [i, bound] of point.bounds.entries()) {
    if (bound <= under) index = i;
    else break;
  }
  if (index < 0) return 0;
  return point.counts
    .slice(0, index + 1)
    .reduce((total, count) => total + count, 0);
}

export function histogramCount(
  points: readonly MetricPoint[],
  selector: MetricSelector,
  window: TimeWindow,
  options: { readonly under?: number; readonly by?: readonly string[] } = {}
): readonly LabeledValue[] {
  const under = options.under ?? null;
  const groups = new Groups();
  for (const { point, value } of growth(
    picked(points, selector, 'histogram'),
    window,
    (p) => countUnder(p, under)
  ))
    groups.add(labelsBy(point.attributes, options.by ?? []), value);
  return groups.list();
}

export function gaugeSeries(
  points: readonly MetricPoint[],
  selector: MetricSelector,
  window: TimeWindow,
  by?: readonly string[]
): readonly LabeledSeries[] {
  const out = new Map<
    string,
    { labels: MetricAttributes; points: SeriesPoint[] }
  >();
  for (const point of picked(points, selector, 'gauge')) {
    if (!inWindow(point.atMs, window)) continue;
    const labels =
      by === undefined ? point.attributes : labelsBy(point.attributes, by);
    const key = labelKey(labels);
    const found = out.get(key) ?? { labels, points: [] };
    found.points.push({ atMs: point.atMs, value: point.value });
    out.set(key, found);
  }
  return [...out.values()].map((series) => ({
    labels: series.labels,
    points: series.points.sort((a, b) => a.atMs - b.atMs),
  }));
}

export function total(values: readonly LabeledValue[]): number {
  return values.reduce((sum, item) => sum + item.value, 0);
}

export function maxOf(series: LabeledSeries): number | null {
  return series.points.length === 0
    ? null
    : Math.max(...series.points.map((point) => point.value));
}

export function minOf(series: LabeledSeries): number | null {
  return series.points.length === 0
    ? null
    : Math.min(...series.points.map((point) => point.value));
}

export function lastOf(series: LabeledSeries): number | null {
  return series.points.at(-1)?.value ?? null;
}
