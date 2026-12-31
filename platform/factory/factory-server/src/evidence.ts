import {
  arrayOf,
  type GuardedType,
  isSafeInteger,
  isString,
  jsonField,
  objectOf,
} from '@platform/factory-shared/checked-shape';
import { type Api, type Issue, labelled } from './github';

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
function describe(line: GuardedType<typeof annotation>) {
  const code =
    /\b(?:TS\d{4,5}|P10-[\w-]+|SRP-[\w-]+)\b/.exec(line.message)?.[0] ?? '';
  return `${line.path}:${line.start_line} ${code}`.trim();
}
export async function evidence(api: Api, issue: Issue) {
  const marker = /<!-- ci-result:\S+ (\d+) (\d+) -->/.exec(issue.body ?? '');
  if (!marker || !labelled(issue, 'ci-failure')) return '';
  const path = `actions/runs/${marker[1]}/attempts/${marker[2]}/jobs?per_page=100`;
  const jobs = jsonField(await api(path), 'jobs');
  if (!Array.isArray(jobs)) return '';
  const target = jobs
    .filter(job)
    .find(
      (j) =>
        issue.title.endsWith(' · ' + j.name) &&
        issue.body?.includes(`<!-- ci-failure:sha=${j.head_sha} -->`)
    );
  const id = target?.check_run_url.match(/\/check-runs\/(\d+)$/)?.[1];
  if (!id) return '';
  const lines = await api(`check-runs/${id}/annotations?per_page=50`);
  if (!arrayOf(annotation)(lines)) return '';
  const locations = lines
    .filter(
      (l) => l.annotation_level === 'failure' && /^[\w./-]+$/.test(l.path)
    )
    .slice(0, 12)
    .map(describe);
  return locations.length
    ? 'Failure locations from the reported run:\n' + locations.join('\n')
    : '';
}
