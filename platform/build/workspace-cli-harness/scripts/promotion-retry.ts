import {
  arrayOf,
  integerBetween,
  isString,
  literal,
  objectOf,
} from './checked-shape';
import type { Gh } from './ci-watchdog-cli';

const id = integerBetween(1, Number.MAX_SAFE_INTEGER);
const release = objectOf({
  id,
  head_sha: isString,
  head_branch: literal('main'),
  path: literal('.github/workflows/deploy.yml'),
  event: literal('push'),
  status: literal('completed'),
  conclusion: literal('failure'),
  run_attempt: literal(1),
  created_at: isString,
  head_repository: objectOf({ full_name: isString }),
});
const releases = objectOf({ workflow_runs: arrayOf(release) });
const evidence = objectOf({
  total_count: id,
  jobs: arrayOf(
    objectOf({
      name: isString,
      id,
      run_id: id,
      head_sha: isString,
      status: literal('completed'),
      conclusion: isString,
      steps: arrayOf(objectOf({ name: isString, conclusion: isString })),
    })
  ),
});

type Options = {
  readonly gh: Gh;
  readonly onRequest?: (run: number) => void;
  readonly repo: string;
  readonly nowMs: number;
  readonly head: string;
};

function latest({ gh, repo, head, nowMs }: Options) {
  const body: unknown = JSON.parse(
    gh([
      'api',
      '-X',
      'GET',
      `repos/${repo}/actions/workflows/deploy.yml/runs`,
      '-f',
      'per_page=1',
    ])
  );
  if (!releases(body)) return;
  const [run] = body.workflow_runs;
  if (!run || run.head_repository.full_name !== repo || run.head_sha !== head)
    return;
  const age = nowMs - Date.parse(run.created_at);
  if (age >= 0 && age < 30 * 60_000) return run.id;
  return undefined;
}

const required = [
  'Build and upload release',
  'Check release integrity',
  'Publish release data',
  'Recover production',
];
const reserve = 'Reserve time for the production operation';
const stopped =
  'Confirm promotion stopped before traffic for insufficient time';
const traffic =
  'Switch traffic to the built version if it is newer than production';

function promotionJob(body: unknown, run: number, head: string) {
  if (!evidence(body) || body.total_count !== body.jobs.length) return;
  const { jobs } = body;
  if (jobs.some((j) => j.run_id !== run || j.head_sha !== head)) return;
  const names = new Map(jobs.map((j) => [j.name, j]));
  if (
    names.size !== jobs.length ||
    required.some((name) => names.get(name)?.conclusion !== 'success')
  )
    return;
  const promotion = names.get('Promote release');
  if (!promotion || promotion.conclusion !== 'failure') return;
  if (
    jobs.some(
      (j) => j !== promotion && !['success', 'skipped'].includes(j.conclusion)
    )
  )
    return;
  return beforeTraffic(promotion.steps) ? promotion.id : undefined;
}

function beforeTraffic(steps: readonly { name: string; conclusion: string }[]) {
  const failed = steps.filter((s) => s.conclusion === 'failure');
  const switches = steps.filter((s) => s.name === traffic);
  if (failed.length !== 1 || switches.length !== 1) return false;
  if (failed[0]?.name === reserve) return switches[0]?.conclusion === 'skipped';
  const marker = steps.filter((s) => s.name === stopped);
  return (
    failed[0]?.name === traffic &&
    marker.length === 1 &&
    marker[0]?.conclusion === 'success'
  );
}

export function retryPromotion(options: Options) {
  const { gh, repo, head } = options;
  if (!/^[a-f0-9]{40}$/.test(head)) return;
  const run = latest(options);
  if (!run) return;
  const body: unknown = JSON.parse(
    gh([
      'api',
      '-X',
      'GET',
      `repos/${repo}/actions/runs/${run}/attempts/1/jobs`,
      '-f',
      'per_page=100',
    ])
  );
  const job = promotionJob(body, run, head);
  if (!job) return;
  if (
    gh([
      'api',
      '-X',
      'GET',
      `repos/${repo}/commits/main`,
      '--jq',
      '.sha',
    ]).trim() !== head ||
    latest(options) !== run
  )
    return;
  options.onRequest?.(run);
  gh(['api', '-X', 'POST', `repos/${repo}/actions/jobs/${job}/rerun`]);
  return `Requested one promotion retry for Release ${run} on ${head} after its safety window did not fit.`;
}
