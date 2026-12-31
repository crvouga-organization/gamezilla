// @io-wall-ok filesystem
import { readdirSync, readFileSync } from 'node:fs';
import {
  arrayOf,
  type GuardedType,
  isSafeInteger,
  isString,
  objectOf,
  optional,
} from './checked-shape';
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
  head_sha: isString,
  html_url: isString,
  created_at: isString,
  updated_at: isString,
  conclusion: nullable(isString),
});
export type Run = GuardedType<typeof runShape> & { conclusion: string };
export const origin = (run: Run) =>
  run.event === 'workflow_run'
    ? run.display_title?.match(/source run (\d+) · ([a-f0-9]{40})$/)
    : undefined;
export function observedRun(run: Run): Run {
  const sha = origin(run)?.[2];
  return sha ? { ...run, head_sha: sha } : run;
}

export const grace = 45 * 60000;
export const workflowsShape = objectOf({
  workflows: arrayOf(objectOf({ path: isString, created_at: isString })),
});
export function workflowCreatedMap(
  pages: readonly GuardedType<typeof workflowsShape>[]
): Map<string, number> {
  const created = new Map<string, number>();
  for (const page of pages)
    for (const w of page.workflows) {
      const at = Date.parse(w.created_at);
      if (Number.isFinite(at))
        created.set(w.path, Math.max(created.get(w.path) ?? 0, at));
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
export function workflowSource(path: string) {
  try {
    if (!/^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(path)) return '';
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

export function stalled(run: Run, source: string, now: number) {
  const minutes = [...source.matchAll(/timeout-minutes:\s*(\d+)/g)].reduce(
    (sum, m) => sum + Number(m[1]),
    0
  );
  return (
    !run.conclusion &&
    now - Date.parse(run.created_at) > grace + (minutes || 60) * 60000
  );
}

export function observers() {
  const result = new Map<string, string[]>();
  const shape = objectOf({
    on: objectOf({ workflow_run: objectOf({ workflows: arrayOf(isString) }) }),
  });
  for (const file of readdirSync('.github/workflows')) {
    const path = '.github/workflows/' + file;
    const source = workflowSource(path);
    if (!source.includes('source run ${{ github.event.workflow_run.id }}'))
      continue;
    try {
      const parsed = Bun.YAML.parse(source);
      if (!shape(parsed)) continue;
      for (const name of parsed.on.workflow_run.workflows)
        result.set(name, [...(result.get(name) ?? []), path]);
    } catch {
      continue;
    }
  }
  return result;
}

const observeFailures = new Set([
  'Deploy Web',
  'Deploy Mobile',
  'Verify Exploratory Testing',
  'Verify Regression Testing',
]);

function expectedObservers(run: Run, expected: Map<string, string[]>) {
  const name = run.name ?? '';
  const paths = expected.get(name) ?? [];
  if (run.name === 'Verify Production Smoke')
    return run.conclusion === 'failure' ? paths : [];
  if (run.conclusion === 'failure' && observeFailures.has(name)) return paths;
  if (run.conclusion !== 'success') return [];
  if (run.name === 'Release')
    return (expected.get('Deploy Web') ?? []).filter(
      (path) =>
        path.endsWith('/verify-production-smoke.yml') ||
        path.endsWith('/verify-release-integrity.yml')
    );
  return paths;
}
export function missingObservers(
  runs: Run[],
  expected: Map<string, string[]>,
  from: number,
  now: number
) {
  const seen = new Set(runs.map((r) => r.path + '@' + origin(r)?.[1]));
  const missing: Run[] = [];
  for (const r of runs) {
    const at = Date.parse(r.updated_at) + grace;
    if (at < from || at > now) continue;
    for (const path of expectedObservers(r, expected)) {
      if (!seen.has(path + '@' + r.id))
        missing.push({
          ...r,
          path,
          event: 'missing-observer',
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
export function superseded(run: Run, jobs: Job[], runs: Run[]) {
  return (
    run.event === 'schedule' &&
    run.conclusion === 'cancelled' &&
    !jobs.some((j) => j.steps?.length) &&
    runs.some(
      (other) =>
        other.path === run.path &&
        other.event === run.event &&
        other.id > run.id
    )
  );
}
