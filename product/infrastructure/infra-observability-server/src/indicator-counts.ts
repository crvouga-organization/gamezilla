import type {
  LabeledSeries,
  LabeledValue,
} from '@platform/observability-archive-shared/metric-query';
import {
  counterIncrease,
  gaugeSeries,
  histogramCount,
} from '@platform/observability-archive-shared/metric-query';
import type {
  MetricMatcher,
  MetricSelector,
  TimeWindow,
} from '@platform/observability-archive-shared/metric-selector';
import type {
  MetricAttributes,
  MetricPoint,
} from '@platform/observability-archive-shared/otlp-metric-points';
import { emittedMetric, environmentSelector } from './emitted-metrics';
import type { MetricIndicator } from './slo-indicators';

export type SliceCounts = {
  readonly labels: MetricAttributes;
  readonly good: number;
  readonly total: number;
};

const TYPE_FOR_KIND: Readonly<Record<MetricIndicator['kind'], string>> = {
  'counter-ratio': 'counter',
  'histogram-under': 'histogram',
  'sample-share': 'gauge',
  'sample-under': 'gauge',
};

export function indicatorSelector(
  indicator: MetricIndicator,
  environment: string,
  extra: readonly MetricMatcher[] = []
): MetricSelector {
  const type = emittedMetric(indicator.metric).contract.type;
  if (TYPE_FOR_KIND[indicator.kind] !== type) {
    throw new Error(
      `observability: indicator ${indicator.sli} (${indicator.kind}) does not fit metric ${indicator.metric} (${type})`
    );
  }
  return environmentSelector({
    metric: indicator.metric,
    environment,
    where: [...indicator.scope, ...extra],
  });
}

function labelText(labels: MetricAttributes): string {
  return JSON.stringify(
    Object.keys(labels)
      .sort()
      .map((key) => [key, labels[key] ?? ''])
  );
}

function joined(
  totals: readonly LabeledValue[],
  goods: readonly LabeledValue[]
): readonly SliceCounts[] {
  const good = new Map(goods.map((item) => [labelText(item.labels), item]));
  return totals.map((item) => ({
    labels: item.labels,
    total: item.value,
    good: Math.min(item.value, good.get(labelText(item.labels))?.value ?? 0),
  }));
}

function sampled(
  series: readonly LabeledSeries[],
  isGood: (value: number) => number
): readonly SliceCounts[] {
  return series.map((each) => ({
    labels: each.labels,
    total: each.points.length,
    good: each.points.reduce((sum, point) => sum + isGood(point.value), 0),
  }));
}

export function indicatorCounts(input: {
  readonly points: readonly MetricPoint[];
  readonly indicator: MetricIndicator;
  readonly environment: string;
  readonly window: TimeWindow;
  readonly by: readonly string[];
}): readonly SliceCounts[] {
  const { points, indicator, environment, window, by } = input;
  const scope = indicatorSelector(indicator, environment);
  switch (indicator.kind) {
    case 'counter-ratio':
      return joined(
        counterIncrease(points, scope, window, by),
        counterIncrease(
          points,
          indicatorSelector(indicator, environment, indicator.good),
          window,
          by
        )
      );
    case 'histogram-under':
      return joined(
        histogramCount(points, scope, window, { by }),
        histogramCount(points, scope, window, {
          by,
          under: indicator.underSeconds,
        })
      );
    case 'sample-share':
      return sampled(gaugeSeries(points, scope, window, by), (value) => value);
    case 'sample-under':
      return sampled(gaugeSeries(points, scope, window, by), (value) =>
        value <= indicator.underSeconds ? 1 : 0
      );
  }
}

export function sliceDimensions(indicator: MetricIndicator): readonly string[] {
  return indicator.sliceBy === null ? [] : [indicator.sliceBy];
}

export function badOf(counts: SliceCounts): number {
  return counts.total - counts.good;
}
