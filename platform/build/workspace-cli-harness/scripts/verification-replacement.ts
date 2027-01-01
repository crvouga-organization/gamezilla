import type { Job, Run } from './workflow-evidence';

export const observationOverlapMs = 60_000;

function pendingReplacement(run: Run, jobs: Job[], snapshot: number) {
  return (
    run.event === 'push' &&
    run.path.startsWith('.github/workflows/verify-') &&
    run.conclusion === 'cancelled' &&
    !jobs.some((job) => job.steps?.length) &&
    Date.parse(run.updated_at) > snapshot - observationOverlapMs
  );
}

export function superseded(run: Run, jobs: Job[], runs: Run[]) {
  const sweep = run.path === '.github/workflows/ops-failure-reconciliation.yml';
  const queue =
    run.path === '.github/workflows/ops-agent-assignment.yml' &&
    run.display_title === 'Ops Agent Assignment · queue';
  return (
    (sweep ||
      queue ||
      run.event === 'schedule' ||
      (run.event === 'push' &&
        run.path.startsWith('.github/workflows/verify-'))) &&
    run.conclusion === 'cancelled' &&
    !jobs.some((j) => j.steps?.length) &&
    runs.some(
      (other) =>
        other.path === run.path &&
        (queue
          ? other.display_title === run.display_title &&
            other.conclusion !== 'cancelled'
          : sweep || other.event === run.event) &&
        other.id > run.id
    )
  );
}

export function skipDisplacedRun(
  run: Run,
  jobs: Job[],
  runs: Run[],
  snapshot: number
) {
  return pendingReplacement(run, jobs, snapshot) || superseded(run, jobs, runs);
}
