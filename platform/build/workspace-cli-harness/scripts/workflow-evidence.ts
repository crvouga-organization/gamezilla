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
    if (r.conclusion !== 'success' || at < from || at > now) continue;
    for (const path of expected.get(r.name ?? '') ?? []) {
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
