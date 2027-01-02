import {
  arrayOf,
  type GuardedType,
  isSafeInteger,
  isString,
  objectOf,
  optional,
} from './checked-shape';
import {
  definition,
  repeatsSchedule,
  sourceAttempt,
  workflowFiles,
  workflowSource,
} from './failure-workflow-history';
import { jsonArrayField, jsonField, jsonRecordField } from './json-fields';
import { nullable } from './json-narrow';
export const runShape = objectOf({
  id: isSafeInteger,
  display_title: optional(isString),
  name: optional(isString),
  run_attempt: isSafeInteger,
  path: isString,
  head_repository: optional(
    (v): v is { full_name: string } | null =>
      v === null || objectOf({ full_name: isString })(v)
  ),
  event: isString,
  actor: optional(nullable(objectOf({ login: isString }))),
  head_sha: isString,
  html_url: isString,
  created_at: isString,
  updated_at: isString,
  conclusion: nullable(isString),
});
export type Run = GuardedType<typeof runShape> & { conclusion: string };
export const origin = (run: Run) =>
  run.event === 'workflow_run' || run.event === 'workflow_dispatch'
    ? run.display_title?.match(/source run (\d+) · ([a-f0-9]{40})$/)
    : undefined;
export function observedRun(run: Run): Run {
  if (repeatsSchedule(run)) return { ...run, event: 'schedule' };
  const sha = origin(run)?.[2];
  return sha ? { ...run, head_sha: sha } : run;
}

export const grace = 45 * 60000;
/** Recovery must start and be seen before `grace` runs out. */
export const recoveryDelay = 20 * 60000;

function jobMinutes(job: unknown): number {
  const strategy = jsonRecordField(job, 'strategy');
  const matrix = jsonRecordField(strategy, 'matrix');
  const limit = jsonField(strategy, 'max-parallel');
  const timeout = jsonField(job, 'timeout-minutes');
  const shards = jsonArrayField(matrix, 'shard');
  if (isSafeInteger(timeout)) {
    const rounds =
      shards && isSafeInteger(limit) && limit > 0
        ? Math.ceil(shards.length / limit)
        : 1;
    return rounds * timeout;
  }
  const budgets = (jsonArrayField(matrix, 'include') ?? [])
    .map((row) => jsonField(row, 'minutes'))
    .filter(isSafeInteger);
  const longest = Math.max(0, ...budgets);
  if (!isSafeInteger(limit) || limit <= 0 || limit >= budgets.length)
    return longest;
  const total = budgets.reduce((sum, value) => sum + value, 0);
  return longest + Math.ceil((total - longest) / limit);
}

export function stalled(run: Run, workflow: unknown, now: number) {
  const jobs = Object.values(jsonRecordField(workflow, 'jobs') ?? {});
  const budget = jobs.reduce<number>((sum, job) => sum + jobMinutes(job), 0);
  return (
    !run.conclusion &&
    now - Date.parse(run.created_at) > grace + (budget || 60) * 60000
  );
}

export function observers() {
  const result = new Map<string, string[]>();
  const shape = objectOf({
    on: objectOf({ workflow_run: objectOf({ workflows: arrayOf(isString) }) }),
  });
  for (const file of workflowFiles()) {
    const path = '.github/workflows/' + file;
    const source = workflowSource(path);
    if (!source.includes('source run ${{ github.event.workflow_run.id '))
      continue;
    const parsed = definition(path);
    if (!shape(parsed)) continue;
    const conditions = [
      ...source.matchAll(
        /github\.event\.workflow_run\.conclusion == '(success|failure)'/g
      ),
    ].map((m) => m[1]);
    for (const name of parsed.on.workflow_run.workflows) {
      for (const status of conditions.length
        ? conditions
        : ['success', 'failure']) {
        const key = name + ':' + status;
        result.set(key, [...(result.get(key) ?? []), path]);
      }
    }
  }
  return result;
}

const observation = (path: string, source: Run): Run => ({
  ...source,
  path,
  event: 'missing-observer',
});

export function passedObservers(runs: readonly Run[]) {
  const sources = new Map(runs.map((run) => [run.id, run]));
  return runs.flatMap((observer) => {
    const [, id, sha] = origin(observer) ?? [];
    const source = sources.get(Number(id));
    if (observer.conclusion !== 'success' || source?.head_sha !== sha)
      return [];
    return [
      {
        ...observation(observer.path, source),
        run_attempt: sourceAttempt(observer),
        conclusion: 'success',
      },
    ];
  });
}

export function missingObservers(
  runs: Run[],
  expected: Map<string, string[]>,
  from: number,
  now: number
) {
  const seen = new Set<string>();
  for (const observer of runs) {
    const source = origin(observer);
    if (source)
      seen.add(
        [observer.path, source[1], sourceAttempt(observer), source[2]].join('@')
      );
  }
  const missing: Run[] = [];
  for (const r of runs) {
    const at = Date.parse(r.updated_at) + grace;
    if (at < from || at > now) continue;
    for (const path of expected.get(r.name + ':' + r.conclusion) ?? []) {
      if (!seen.has([path, r.id, r.run_attempt, r.head_sha].join('@')))
        missing.push({
          ...observation(path, r),
          conclusion: 'no observer for ' + r.html_url,
        });
    }
  }
  return missing;
}

export const jobShape = objectOf({
  name: isString,
  conclusion: isString,
  steps: optional(
    arrayOf(
      objectOf({
        name: isString,
        conclusion: (v): v is string | null => v === null || isString(v),
      })
    )
  ),
});
export type Job = GuardedType<typeof jobShape>;
