import type { MetricSource } from '@pkgs/observability-archive-shared-ts/metric-archive';
import {
  selects,
  windowEnding,
} from '@pkgs/observability-archive-shared-ts/metric-selector';
import { seriesKey } from '@pkgs/observability-archive-shared-ts/otlp-metric-points';
import { EXPERIENCE_TARGET_METRIC } from '@pkgs/observability-root-shared-ts/experience-metrics';
import { OUTBOX_DRAIN_RUNS_METRIC } from '@pkgs/observability-root-shared-ts/outbox-metrics';
import { environmentSelector } from './emitted-metrics';

export type ReportSource = 'devices' | 'background';

const METRIC_OF: Readonly<Record<ReportSource, string>> = {
  devices: EXPERIENCE_TARGET_METRIC.name,
  background: OUTBOX_DRAIN_RUNS_METRIC.name,
};

const REPORT_WINDOW_MS = 86_400_000;

export async function reportsHeard(input: {
  readonly source: MetricSource;
  readonly reports: ReportSource;
  readonly environment: string;
  readonly atMs: number;
}): Promise<number> {
  const metric = METRIC_OF[input.reports];
  const window = windowEnding(input.atMs, REPORT_WINDOW_MS);
  const selector = environmentSelector({
    metric,
    environment: input.environment,
    where: [],
  });
  const series = new Set<string>();
  for (const point of await input.source.points(window, [metric])) {
    if (point.atMs <= window.fromMs || point.atMs > window.toMs) continue;
    if (selects(point, selector)) series.add(seriesKey(point));
  }
  return series.size;
}
