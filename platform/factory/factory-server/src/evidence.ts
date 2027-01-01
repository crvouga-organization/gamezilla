import {
  arrayOf,
  type GuardedType,
  isSafeInteger,
  isString,
  jsonField,
  objectOf,
} from '@platform/factory-shared/checked-shape';
import { type Api, type Issue, labelled } from './github';

const resultMarker = (i: Issue) =>
  /<!-- ci-result:\S+ (\d+) (\d+)(?: ([a-f0-9]{40}|-) (?:\d+\.\d+|-))? -->/.exec(
    i.body ?? ''
  );
export const failureSha = (i: Issue) => {
  const sha = resultMarker(i)?.[3];
  if (sha) return sha === '-' ? undefined : sha;
  return (
    / · commit `([a-f0-9]{40})`/.exec(i.body ?? '')?.[1] ??
    /<!-- ci-failure:sha=([a-f0-9]{40}) -->/.exec(i.body ?? '')?.[1]
  );
};

const job = objectOf({
  name: isString,
  check_run_url: isString,
  head_sha: isString,
});
const annotation = objectOf({
  path: isString,
  start_line: isSafeInteger,
  annotation_level: isString,
  message: isString,
});
function scenarioLocations(line: GuardedType<typeof annotation>): string[] {
  if (line.path !== 'platform/spec-languages/gherkin-server/src/bun-test.ts')
    return [];
  const [feature, step, definition] = line.message.split('\n', 3);
  const start = /^\s*feature:\s+([\w./-]+\.feature:\d+)\b/.exec(
    feature ?? ''
  )?.[1];
  if (!start) return [];
  const failing = /^\s*step:.*\(([\w./-]+\.feature:\d+)\)\s*$/.exec(
    step ?? ''
  )?.[1];
  const source =
    /^\s*definition:\s+(?:\/home\/runner\/work\/[^/]+\/[^/]+\/)?([\w./-]+\.tsx?:\d+)\s*$/.exec(
      definition ?? ''
    )?.[1];
  return [start, failing, source].filter(
    (path): path is string =>
      !!path &&
      /^(?:product|platform|apps)\//.test(path) &&
      !path.split('/').some((part) => !part || part.startsWith('.'))
  );
}

function describe(line: GuardedType<typeof annotation>) {
  const code =
    /\b(?:TS\d{4,5}|P10-[\w-]+|SRP-[\w-]+)\b/.exec(line.message)?.[0] ?? '';
  return `${line.path}:${line.start_line} ${code}`.trim();
}
export async function evidence(api: Api, issue: Issue) {
  const marker = resultMarker(issue);
  if (!marker || !labelled(issue, 'ci-failure')) return '';
  const path = `actions/runs/${marker[1]}/attempts/${marker[2]}/jobs?per_page=100`;
  const jobs = jsonField(await api(path), 'jobs');
  if (!Array.isArray(jobs)) return '';
  const name = issue.title.split(' · ')[1];
  const target = jobs
    .filter(job)
    .filter(
      (j) =>
        failureSha(issue) === j.head_sha &&
        (name === j.name || name?.startsWith(j.name + ' / '))
    )
    .sort((a, b) => b.name.length - a.name.length)[0];
  const id = target?.check_run_url.match(/\/check-runs\/(\d+)$/)?.[1];
  if (!id) return '';
  const lines = await api(`check-runs/${id}/annotations?per_page=50`);
  if (!arrayOf(annotation)(lines)) return '';
  const failures = lines.filter(
    (l) => l.annotation_level === 'failure' && /^[\w./-]+$/.test(l.path)
  );
  const locations = [
    ...new Set([
      ...failures.flatMap(scenarioLocations),
      ...failures.map(describe),
    ]),
  ].slice(0, 12);
  return locations.length
    ? 'Failure locations from the reported run:\n' + locations.join('\n')
    : '';
}
