const MINUTE = 60_000;
const MIN_TICK_MS = 4 * MINUTE;
const MONITORS_SLICE_MS = 15 * MINUTE;
const RELEASE_FRESH_MS = 30 * MINUTE;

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

export function monitorWake(
  monitors: readonly PipelineRun[],
  release: PipelineRun | undefined,
  now: number
): 'recover' | 'due' | null {
  const checked = monitors.find(
    ({ trigger, recovery }) => trigger === 'schedule' || recovery
  );
  if (
    release?.trigger === 'push' &&
    release.outcome === 'failure' &&
    release.attempt === 1 &&
    now - Date.parse(release.createdAt) < RELEASE_FRESH_MS &&
    (checked?.createdAt ?? '') < release.updatedAt
  )
    return 'recover';
  const last = monitors[0];
  return last === undefined ||
    Math.floor(Date.parse(last.createdAt) / MONITORS_SLICE_MS) <
      Math.floor(now / MONITORS_SLICE_MS)
    ? 'due'
    : null;
}
