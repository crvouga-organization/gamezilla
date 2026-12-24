import type { WorkflowRun } from './workflow-runs';
import { EXPLORATORY_WORKFLOW, isRunOf } from './workflow-runs';

export type Capacity = {
  readonly shards: number;
  readonly why: string;
};

const MINUTE_MS = 60_000;
const PATIENCE_MS = MINUTE_MS;
const ABANDONED_MS = 60 * MINUTE_MS;
const BUSY_RUNS = 30;

export function waitingRuns(
  runs: readonly WorkflowRun[],
  now: number
): readonly WorkflowRun[] {
  return runs.filter((run) => {
    const age = now - Date.parse(run.created_at);
    return (
      run.status === 'queued' &&
      !isRunOf(run, EXPLORATORY_WORKFLOW) &&
      age > PATIENCE_MS &&
      age < ABANDONED_MS
    );
  });
}

export function capacityFor(
  runs: readonly WorkflowRun[],
  now: number,
  maxShards: number
): Capacity {
  const waiting = waitingRuns(runs, now).length;
  const active = runs.filter(
    (run) => run.status === 'in_progress' && !isRunOf(run, EXPLORATORY_WORKFLOW)
  ).length;
  if (waiting > 2)
    return {
      shards: 0,
      why: `${String(waiting)} other runs have been waiting for a runner for over a minute`,
    };
  if (waiting > 0)
    return {
      shards: 1,
      why: `${String(waiting)} other runs are waiting for a runner`,
    };
  if (active > BUSY_RUNS)
    return {
      shards: Math.ceil(maxShards / 2),
      why: `${String(active)} other runs are active`,
    };
  return { shards: maxShards, why: 'no other run is waiting' };
}
