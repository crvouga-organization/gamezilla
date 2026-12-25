import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import { gaugeSeries } from '@platform/observability-archive-shared/metric-query';
import type { TimeWindow } from '@platform/observability-archive-shared/metric-selector';
import type { Measure } from '@platform/openslo-shared/registry';
import { indicatorCounts, indicatorSelector } from './indicator-counts';
import type {
  MetricIndicator,
  SampleShareIndicator,
  SampleUnderIndicator,
} from './slo-indicators';
import { isSampled, metricIndicators } from './slo-indicators';
import { SYNTHETIC_CHECK_DIMENSION } from './synthetic-checks';

const MINUTE_MS = 60_000;

export function metricMeasures(input: {
  readonly source: MetricSource;
  readonly environment: string;
  readonly slis: readonly string[];
}): Readonly<Record<string, Measure>> {
  if (input.environment.trim() === '') {
    throw new Error('observability: metric measures need an environment');
  }
  const measures: Record<string, Measure> = {};
  for (const sli of input.slis) {
    const indicator = metricIndicators().find((i) => i.sli === sli);
    if (indicator === undefined) {
      throw new Error(`observability: no metric indicator named ${sli}`);
    }
    measures[sli] = isSampled(indicator)
      ? samplesOf(indicator, input.environment, input.source)
      : totalsOf(indicator, input.environment, input.source);
  }
  return measures;
}

function windowOf(context: {
  readonly startMs: number;
  readonly endMs: number;
}): TimeWindow {
  return { fromMs: context.startMs, toMs: context.endMs };
}

function totalsOf(
  indicator: MetricIndicator,
  environment: string,
  source: MetricSource
): Measure {
  return async (context) => {
    const window = windowOf(context);
    const points = await source.points(window, [indicator.metric]);
    const counts = indicatorCounts({
      points,
      indicator,
      environment,
      window,
      by: [],
    });
    const good = counts.reduce((sum, each) => sum + each.good, 0);
    const total = counts.reduce((sum, each) => sum + each.total, 0);
    return { kind: 'totals', good: Math.min(good, total), total };
  };
}

type Sampled = SampleShareIndicator | SampleUnderIndicator;

function runOf(indicator: Sampled, atMs: number): number {
  return indicator.cadence === 'sparse' ? atMs : Math.floor(atMs / MINUTE_MS);
}

function goodSample(indicator: Sampled, value: number): boolean {
  return indicator.kind === 'sample-under'
    ? value <= indicator.underSeconds
    : value >= 1;
}

type Run = {
  atMs: number;
  good: boolean;
  checks: Set<string>;
  slow: Set<string>;
};

function emptyRun(atMs: number): Run {
  return {
    checks: new Set<string>(),
    slow: new Set<string>(),
    atMs,
    good: true,
  };
}

function sliceOf(
  indicator: Sampled,
  labels: Readonly<Record<string, string>>
): string {
  return indicator.sliceBy === null ? '' : (labels[indicator.sliceBy] ?? '');
}

function addPoint(input: {
  readonly runs: Map<number, Run>;
  readonly indicator: Sampled;
  readonly labels: Readonly<Record<string, string>>;
  readonly point: { readonly atMs: number; readonly value: number };
}): void {
  const { runs, indicator, labels, point } = input;
  const key = runOf(indicator, point.atMs);
  const good = goodSample(indicator, point.value);
  const seen = runs.get(key) ?? emptyRun(point.atMs);
  const check = labels[SYNTHETIC_CHECK_DIMENSION] ?? '';
  if (check !== '') seen.checks.add(check);
  const sliced = sliceOf(indicator, labels);
  if (!good && sliced !== '') seen.slow.add(sliced);
  runs.set(key, {
    checks: seen.checks,
    slow: seen.slow,
    atMs: Math.max(seen.atMs, point.atMs),
    good: seen.good && good,
  });
}

function samplesOf(
  indicator: Sampled,
  environment: string,
  source: MetricSource
): Measure {
  const expected =
    indicator.scope.find(
      (scope) => scope.key === SYNTHETIC_CHECK_DIMENSION && scope.op === 'is'
    )?.values ?? [];
  const by = [
    ...new Set([
      SYNTHETIC_CHECK_DIMENSION,
      ...(indicator.sliceBy === null ? [] : [indicator.sliceBy]),
    ]),
  ];
  return async (context) => {
    const window = windowOf(context);
    const points = await source.points(window, [indicator.metric]);
    const runs = new Map<number, Run>();
    for (const each of gaugeSeries(
      points,
      indicatorSelector(indicator, environment),
      window,
      by
    )) {
      for (const point of each.points)
        addPoint({ runs, indicator, labels: each.labels, point });
    }
    const events = [...runs.values()]
      .map((run) => ({
        atMs: run.atMs,
        good: run.good && expected.every((check) => run.checks.has(check)),
        ...(run.slow.size === 0 ? {} : { slow: [...run.slow].sort() }),
      }))
      .sort((a, b) => a.atMs - b.atMs);
    return { kind: 'events', events };
  };
}
