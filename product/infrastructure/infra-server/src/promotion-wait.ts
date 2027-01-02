import type { RecordedDeployment } from './promotion';

const LONGEST_WAIT_FOR_MAIN_MS = 2 * 60_000;

export function productionHasWaited(
  deployments: readonly RecordedDeployment[],
  nowMs: number
): boolean {
  const newest = Math.max(
    ...deployments.map((entry) => Date.parse(entry.created_on))
  );
  return nowMs - newest >= LONGEST_WAIT_FOR_MAIN_MS;
}
