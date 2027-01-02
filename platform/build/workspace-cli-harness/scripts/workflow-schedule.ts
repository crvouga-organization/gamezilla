import { arrayOf, type GuardedType, isString, objectOf } from './checked-shape';
import { repeatsSchedule } from './failure-workflow-history';
import { grace, type Run } from './workflow-evidence';

export const workflowsShape = objectOf({
  workflows: arrayOf(objectOf({ path: isString, created_at: isString })),
});

export function workflowCreatedMap(
  pages: readonly GuardedType<typeof workflowsShape>[]
): Map<string, number> {
  const created = new Map<string, number>();
  for (const page of pages)
    for (const workflow of page.workflows) {
      const at = Date.parse(workflow.created_at);
      if (Number.isFinite(at))
        created.set(
          workflow.path,
          Math.max(created.get(workflow.path) ?? 0, at)
        );
    }
  return created;
}

export function due(cron: string, start: number, end: number): boolean {
  const expected = Bun.cron.parse(cron, new Date(start));
  return expected !== null && expected.getTime() <= end;
}

export function scheduleDue(
  crons: readonly { cron: string }[],
  {
    start,
    now,
    createdAt,
    allowance = grace,
  }: { start: number; now: number; createdAt: number; allowance?: number }
): boolean {
  const baseline = Math.max(start, createdAt);
  return crons.some((s) => due(s.cron, baseline, now - allowance));
}

/** A failed run still met its schedule: its jobs report their own issues. */
export function scheduleObserved(run: Run) {
  return (
    run.event === 'schedule' ||
    (repeatsSchedule(run) && run.conclusion !== 'skipped')
  );
}

/** A run also covers the ticks that pass while it works. */
export function coveredUntil(runs: readonly Run[], now: number) {
  return Math.max(
    0,
    ...runs
      .filter(scheduleObserved)
      .map((run) => (run.conclusion ? Date.parse(run.updated_at) : now))
  );
}
