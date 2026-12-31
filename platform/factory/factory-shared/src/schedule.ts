import { assert } from '@platform/assert-shared/singleton';

const MINUTE = 60_000;
const MIN_TICK_MS = 4 * MINUTE;

type Recovery = {
  readonly after: string;
  readonly withinMs: number;
  readonly inputs: Readonly<Record<string, string>>;
};
export type PeriodicPipeline = {
  readonly pipeline: string;
  readonly intervalMs: number;
  readonly recovery?: Recovery;
};
export type Schedule = {
  readonly pipeline: string;
  readonly periodic: readonly PeriodicPipeline[];
};

export type Trigger = 'schedule' | 'manual' | 'push' | 'item' | 'other';
export type PipelineRun = {
  readonly id: number;
  readonly attempt: number;
  readonly trigger: Trigger;
  readonly title: string;
  readonly recovery: boolean;
  readonly phase: 'waiting' | 'running' | 'done';
  readonly outcome:
    | 'success'
    | 'failure'
    | 'cancelled'
    | 'skipped'
    | 'other'
    | 'none';
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly url: string;
};

export function shouldTick(
  self: PipelineRun,
  runs: readonly PipelineRun[],
  now: number
): boolean {
  const newer = runs.some(
    ({ trigger, id, phase }) =>
      trigger !== 'item' && id > self.id && phase !== 'done'
  );
  if (newer) return false;
  if (self.attempt === 1 && now - Date.parse(self.createdAt) < MIN_TICK_MS)
    throw new Error(
      'The factory clock has no wait timer. Restore it, or runs would restart without a pause.'
    );
  return true;
}

function needsRecovery(
  runs: readonly PipelineRun[],
  failed: PipelineRun | undefined,
  withinMs: number,
  now: number
): boolean {
  const checked = runs.find(
    ({ trigger, recovery }) => trigger === 'schedule' || recovery
  );
  return (
    failed?.trigger === 'push' &&
    failed.outcome === 'failure' &&
    failed.attempt === 1 &&
    now - Date.parse(failed.createdAt) < withinMs &&
    (checked?.createdAt ?? '') < failed.updatedAt
  );
}

export function periodicWake(
  job: PeriodicPipeline,
  runs: readonly PipelineRun[],
  failed: PipelineRun | undefined,
  now: number
): 'recover' | 'due' | null {
  if (
    job.recovery !== undefined &&
    needsRecovery(runs, failed, job.recovery.withinMs, now)
  )
    return 'recover';
  const { intervalMs } = job;
  assert.positive(intervalMs, 'A periodic pipeline needs a positive interval');
  const last = runs[0];
  return last === undefined ||
    Math.floor(Date.parse(last.createdAt) / intervalMs) <
      Math.floor(now / intervalMs)
    ? 'due'
    : null;
}
