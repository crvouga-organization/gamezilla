import type { Run } from './overview';
import { matches } from './search';
import { duration, elapsed } from './time-text';

export type RunState = 'waiting' | 'running' | 'passed' | 'failed' | 'other';
export type RunFilter = 'all' | 'active' | 'failed' | 'passed' | 'other';
export type RunCounts = Readonly<Record<RunState, number>>;
export type Reliability = {
  readonly passed: number;
  readonly finished: number;
  readonly percent: number | undefined;
};
export type RunTitle = {
  readonly pipeline: string;
  readonly subject: string | undefined;
};

const FAILED: ReadonlySet<Run['outcome']> = new Set<Run['outcome']>([
  'failure',
  'cancelled',
]);
const SEPARATOR = ' · ';

export function runState(run: Run): RunState {
  if (run.phase !== 'done') return run.phase;
  if (run.outcome === 'success') return 'passed';
  return FAILED.has(run.outcome) ? 'failed' : 'other';
}

export function isActive(run: Run): boolean {
  return run.phase !== 'done';
}

export function countRuns(runs: readonly Run[] | undefined): RunCounts {
  const counts = { waiting: 0, running: 0, passed: 0, failed: 0, other: 0 };
  for (const run of runs ?? []) counts[runState(run)] += 1;
  return counts;
}

export function reliability(runs: readonly Run[] | undefined): Reliability {
  const { passed, failed } = countRuns(runs);
  const finished = passed + failed;
  if (finished === 0) return { passed, finished, percent: undefined };
  return { passed, finished, percent: Math.round((passed / finished) * 100) };
}

function inFilter(state: RunState, filter: RunFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'active') return state === 'waiting' || state === 'running';
  return state === filter;
}

export function filterRuns(
  runs: readonly Run[] | undefined,
  filter: RunFilter,
  query: string
): readonly Run[] {
  return (runs ?? []).filter(
    (run) =>
      inFilter(runState(run), filter) &&
      matches(query, run.title, run.trigger, run.phase, run.outcome, run.id)
  );
}

export function runTitle(title: string): RunTitle {
  const trimmed = title.trim();
  const at = trimmed.indexOf(SEPARATOR);
  if (at === -1) return { pipeline: trimmed || 'Run', subject: undefined };
  const subject = trimmed.slice(at + SEPARATOR.length).trim();
  return {
    pipeline: trimmed.slice(0, at).trim(),
    subject: subject || undefined,
  };
}

const TRIGGERS: Readonly<Record<Run['trigger'], string>> = {
  schedule: 'Scheduled',
  manual: 'Manual',
  push: 'Push',
  item: 'Work item',
  other: 'Other',
};

export function triggerText(run: Run): string {
  return TRIGGERS[run.trigger];
}

export function runDuration(run: Run, now: number): string {
  return isActive(run)
    ? elapsed(run.createdAt, now)
    : duration(run.createdAt, run.updatedAt);
}
