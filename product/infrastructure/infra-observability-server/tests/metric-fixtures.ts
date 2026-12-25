import type {
  CounterPoint,
  GaugePoint,
  HistogramPoint,
  MetricAttributes,
  MetricPoint,
  Temporality,
} from '@pkgs/observability-archive-shared-ts/otlp-metric-points';
import { HISTOGRAM_BOUNDARIES } from '@pkgs/observability-root-shared-ts/metric-contract';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export type Range = {
  readonly fromMs: number;
  readonly toMs: number;
  readonly stepMs?: number;
  readonly temporality?: Temporality;
};

function exportTimes(range: Range): readonly number[] {
  const step = range.stepMs ?? MINUTE;
  const count = Math.floor((range.toMs - range.fromMs) / step);
  return Array.from({ length: count }, (_, i) => range.fromMs + (i + 1) * step);
}

function withEnvironment(
  environment: string,
  attributes: MetricAttributes
): MetricAttributes {
  return { ...attributes, 'deployment.environment.name': environment };
}

export function counter(input: {
  readonly name: string;
  readonly environment: string;
  readonly attributes?: MetricAttributes;
  readonly perSecond: number;
  readonly range: Range;
}): readonly CounterPoint[] {
  const temporality = input.range.temporality ?? 'cumulative';
  const step = input.range.stepMs ?? MINUTE;
  const attributes = withEnvironment(input.environment, input.attributes ?? {});
  return exportTimes(input.range).map((atMs) => ({
    kind: 'counter',
    name: input.name,
    attributes,
    temporality,
    startMs: temporality === 'delta' ? atMs - step : input.range.fromMs,
    atMs,
    value:
      (input.perSecond *
        (temporality === 'delta' ? step : atMs - input.range.fromMs)) /
      1000,
  }));
}

export function histogram(input: {
  readonly name: string;
  readonly environment: string;
  readonly attributes?: MetricAttributes;
  readonly perSecond: number;
  readonly seconds: number;
  readonly range: Range;
  readonly bounds?: readonly number[];
}): readonly HistogramPoint[] {
  const bounds = input.bounds ?? HISTOGRAM_BOUNDARIES;
  const bucket = bounds.findIndex((bound) => input.seconds <= bound);
  const at = bucket === -1 ? bounds.length : bucket;
  return counter(input).map((point) => ({
    kind: 'histogram',
    name: point.name,
    attributes: point.attributes,
    temporality: point.temporality,
    startMs: point.startMs,
    atMs: point.atMs,
    count: point.value,
    sum: point.value * input.seconds,
    bounds,
    counts: Array.from({ length: bounds.length + 1 }, (_, i) =>
      i === at ? point.value : 0
    ),
  }));
}

export function gauge(input: {
  readonly name: string;
  readonly environment: string;
  readonly attributes?: MetricAttributes;
  readonly points: readonly { readonly atMs: number; readonly value: number }[];
}): readonly GaugePoint[] {
  const attributes = withEnvironment(input.environment, input.attributes ?? {});
  return input.points.map((point) => ({
    kind: 'gauge',
    name: input.name,
    attributes,
    atMs: point.atMs,
    value: point.value,
  }));
}

export type Traffic = {
  readonly group: string;
  readonly statusClass: string;
  readonly perSecond: number;
  readonly seconds: number;
};

export function httpTraffic(
  environment: string,
  traffic: readonly Traffic[],
  range: Range
): readonly MetricPoint[] {
  return traffic.flatMap((t): MetricPoint[] => {
    const attributes = {
      'http.request.method': 'GET',
      'app.http.status_class': t.statusClass,
      'app.http.route_group': t.group,
    };
    return [
      ...counter({
        name: 'http.server.requests',
        environment,
        attributes,
        perSecond: t.perSecond,
        range,
      }),
      ...histogram({
        name: 'http.server.request.duration',
        environment,
        attributes,
        perSecond: t.perSecond,
        seconds: t.seconds,
        range,
      }),
    ];
  });
}

export function replays(
  environment: string,
  outcomes: Readonly<Record<string, number>>,
  range: Range
): readonly MetricPoint[] {
  return Object.entries(outcomes).flatMap(([outcome, perSecond]) =>
    counter({
      name: 'sync.mutation.replays',
      environment,
      attributes: { 'app.mutation.outcome': outcome },
      perSecond,
      range,
    })
  );
}
