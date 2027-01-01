import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import { SYNC_PHASE_METRIC } from '@platform/observability-shared/metric-contract';
import { indicatorCounts } from './indicator-counts';
import { syncPhase } from './slo-target-indicators';

const DAY_MS = 86_400_000;

const PHASES = [
  ['Loads answered within 400 ms of sending', 'read-answer-tail'],
  ['Loads decoded within 50 ms of the answer', 'read-decode-tail'],
  ['Own changes given the database within 25 ms', 'local-write-wait-fast'],
] as const;

export async function syncPhaseReport(input: {
  readonly source: MetricSource;
  readonly environment: string;
  readonly nowMs: number;
}): Promise<string> {
  const window = { fromMs: input.nowMs - DAY_MS, toMs: input.nowMs };
  const indicators = PHASES.map(([label, target]) => ({
    label,
    indicator: syncPhase(target),
  }));
  const points = await input.source.points(window, [SYNC_PHASE_METRIC.name]);
  const lines = indicators.map(({ label, indicator }) => {
    const counts = indicatorCounts({
      points,
      indicator,
      environment: input.environment,
      window,
      by: [],
    });
    const good = counts.reduce((sum, each) => sum + each.good, 0);
    const total = counts.reduce((sum, each) => sum + each.total, 0);
    return `- ${label}: ${total === 0 ? 'no events' : `${Math.round(good)} of ${Math.round(total)}`}`;
  });
  return [
    '## Where device time goes (last 24 hours, not an objective)',
    '',
    ...lines,
  ].join('\n');
}
