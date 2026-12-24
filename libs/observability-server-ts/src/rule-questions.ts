import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { LabeledSeries } from '@pkgs/observability-archive-shared-ts/metric-query';
import {
  counterIncrease,
  gaugeSeries,
  total,
} from '@pkgs/observability-archive-shared-ts/metric-query';
import type {
  MetricMatcher,
  TimeWindow,
} from '@pkgs/observability-archive-shared-ts/metric-selector';
import {
  selects,
  windowEnding,
} from '@pkgs/observability-archive-shared-ts/metric-selector';
import type { MetricPoint } from '@pkgs/observability-archive-shared-ts/otlp-metric-points';
import { parseDuration } from '@pkgs/openslo-shared-ts/window';
import type { RuleQuestion } from './alert-rule';
import { environmentSelector } from './emitted-metrics';
import type { SliceCounts } from './indicator-counts';
import { indicatorCounts, sliceDimensions } from './indicator-counts';
import type { MetricIndicator } from './slo-indicators';

export function durationMs(duration: string): number {
  const ms = parseDuration(duration);
  assert.ok(
    ms !== null && ms > 0,
    `observability: ${duration} is not a duration`
  );
  return ms ?? 0;
}

export function lastWindow(
  question: RuleQuestion,
  duration: string
): TimeWindow {
  return windowEnding(question.nowMs, durationMs(duration));
}

async function pointsOf(
  question: RuleQuestion,
  metric: string,
  window: TimeWindow
): Promise<readonly MetricPoint[]> {
  return question.source.points(window, [metric]);
}

export async function counterCount(
  question: RuleQuestion,
  input: {
    readonly metric: string;
    readonly where?: readonly MetricMatcher[];
    readonly window: string;
  }
): Promise<number> {
  const window = lastWindow(question, input.window);
  const selector = environmentSelector({
    metric: input.metric,
    environment: question.environment,
    where: input.where ?? [],
  });
  return total(
    counterIncrease(
      await pointsOf(question, input.metric, window),
      selector,
      window
    )
  );
}

export async function gaugeSeriesOver(
  question: RuleQuestion,
  input: {
    readonly metric: string;
    readonly where?: readonly MetricMatcher[];
    readonly window: string;
    readonly by?: readonly string[];
  }
): Promise<readonly LabeledSeries[]> {
  const window = lastWindow(question, input.window);
  const selector = environmentSelector({
    metric: input.metric,
    environment: question.environment,
    where: input.where ?? [],
  });
  return gaugeSeries(
    await pointsOf(question, input.metric, window),
    selector,
    window,
    input.by
  );
}

export async function slicesSeen(
  question: RuleQuestion,
  input: {
    readonly metric: string;
    readonly where: readonly MetricMatcher[];
    readonly window: string;
    readonly by: string | null;
  }
): Promise<ReadonlySet<string>> {
  const window = lastWindow(question, input.window);
  const selector = environmentSelector({
    metric: input.metric,
    environment: question.environment,
    where: input.where,
  });
  const seen = new Set<string>();
  for (const point of await pointsOf(question, input.metric, window)) {
    if (point.atMs <= window.fromMs || point.atMs > window.toMs) continue;
    if (!selects(point, selector)) continue;
    seen.add(input.by === null ? '' : (point.attributes[input.by] ?? ''));
  }
  return seen;
}

export async function indicatorSlices(
  question: RuleQuestion,
  indicator: MetricIndicator,
  duration: string
): Promise<readonly SliceCounts[]> {
  const window = lastWindow(question, duration);
  return indicatorCounts({
    points: await pointsOf(question, indicator.metric, window),
    indicator,
    environment: question.environment,
    window,
    by: sliceDimensions(indicator),
  });
}
