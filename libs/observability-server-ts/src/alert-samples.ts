import type { InstantSample } from '@pkgs/observability-root-shared-ts/prometheus';
import { CI_WORKFLOW_DIMENSION, type CiWorkflow } from './ci-workflow-results';
import { labelOf } from './emitted-metrics';

const TOP_LEVEL_BOOL_RE = /[<>!=]=?\s+bool\s+[0-9.]+\)?$/;

export function isTopLevelBoolExpr(expr: string): boolean {
  return TOP_LEVEL_BOOL_RE.test(expr.trim());
}

export function isAlertFiring(
  expr: string,
  samples: readonly Pick<InstantSample, 'value'>[]
): boolean {
  if (isTopLevelBoolExpr(expr)) {
    return samples.some((sample) => sample.value >= 1);
  }
  return samples.length > 0;
}

export function sampleSummary(samples: readonly InstantSample[]): string {
  const parts = samples.slice(0, 5).map((sample) => {
    const labelEntries = Object.entries(sample.labels)
      .slice(0, 4)
      .map(([k, v]) => `${k}=${v}`)
      .join(',');
    const valueText = String(Number(sample.value.toPrecision(4)));
    return labelEntries === '' ? valueText : `{${labelEntries}}=${valueText}`;
  });
  return parts.join(', ');
}

export function onlyReportsOwnVerdict(
  samples: readonly InstantSample[],
  judging: CiWorkflow | undefined
): boolean {
  const label = labelOf(CI_WORKFLOW_DIMENSION);
  return (
    judging !== undefined &&
    samples.every((sample) => sample.labels[label] === judging)
  );
}
