import type { Firing } from './alert-rule';
import { CI_WORKFLOW_DIMENSION, type CiWorkflow } from './ci-workflow-results';

export function sampleSummary(firings: readonly Firing[]): string {
  const parts = firings.slice(0, 5).map((firing) => {
    const labelEntries = Object.entries(firing.labels)
      .slice(0, 4)
      .map(([k, v]) => `${k}=${v}`)
      .join(',');
    const valueText = String(Number(firing.value.toPrecision(4)));
    return labelEntries === '' ? valueText : `{${labelEntries}}=${valueText}`;
  });
  return parts.join(', ');
}

export function onlyReportsOwnVerdict(
  firings: readonly Firing[],
  judging: CiWorkflow | undefined
): boolean {
  return (
    judging !== undefined &&
    firings.every((firing) => firing.labels[CI_WORKFLOW_DIMENSION] === judging)
  );
}
