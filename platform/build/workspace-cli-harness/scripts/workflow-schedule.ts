import { arrayOf, type GuardedType, isString, objectOf } from './checked-shape';
import { resultScope } from './failure-workflow-history';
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
  { start, now, createdAt }: { start: number; now: number; createdAt: number }
): boolean {
  const baseline = Math.max(start, createdAt);
  return crons.some((s) => due(s.cron, baseline, now - grace));
}

export function equivalentDispatch(path: string) {
  return (
    resultScope(path, 'workflow_dispatch') === resultScope(path, 'schedule')
  );
}

export function scheduleObserved(run: Run) {
  return (
    run.event === 'schedule' ||
    (run.event === 'workflow_dispatch' &&
      run.conclusion === 'success' &&
      (equivalentDispatch(run.path) ||
        (run.path === '.github/workflows/ops-agent-assignment.yml' &&
          run.display_title === 'Ops Agent Assignment · queue')))
  );
}
