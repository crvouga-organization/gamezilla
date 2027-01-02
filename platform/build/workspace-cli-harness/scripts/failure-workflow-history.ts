// @io-wall-ok filesystem
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arrayOf, isString } from './checked-shape';
import { jsonArrayField, jsonField, jsonRecordField } from './json-fields';
import type { Run } from './workflow-evidence';

const dir = '.github/workflows/';
const root = join(import.meta.dir, '../../../..');
export const workflowFiles = () =>
  readdirSync(join(root, dir)).filter((f) => /\.ya?ml$/.test(f));
export function workflowSource(path: string) {
  try {
    if (!/^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(path)) return '';
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return '';
  }
}

const definitions = new Map<string, unknown>();
export function definition(path: string) {
  if (!definitions.has(path)) {
    try {
      definitions.set(path, Bun.YAML.parse(workflowSource(path)));
    } catch {
      definitions.set(path, null);
    }
  }
  return definitions.get(path);
}
function currentEvent(path: string, event: string) {
  if (event !== 'workflow_dispatch' || !/\/(?:verify|ops|deploy)-/.test(path))
    return event;
  const on = jsonRecordField(definition(path), 'on');
  if (on?.['workflow_dispatch'] !== null || Object.keys(on).length !== 2)
    return event;
  if (on['push'] && path.startsWith(dir + 'verify-')) return 'push';
  return on['schedule'] ? 'schedule' : event;
}

export function recoverable(workflow: unknown) {
  const on = jsonRecordField(workflow, 'on');
  if (
    !on?.['schedule'] ||
    !('workflow_dispatch' in on) ||
    Object.keys(on).length !== 2
  )
    return false;
  const inputs = jsonRecordField(on['workflow_dispatch'], 'inputs') ?? {};
  return Object.values(inputs).every(
    (input) => jsonField(input, 'required') !== true
  );
}

export function repeatsSchedule(run: Run) {
  const workflow = definition(run.path);
  if (run.event !== 'workflow_dispatch' || !recoverable(workflow)) return false;
  return (
    jsonRecordField(workflow, 'on')?.['workflow_dispatch'] === null ||
    run.actor?.login === 'github-actions[bot]'
  );
}

export function currentRun(run: Run): Run {
  return currentEvent(run.path, run.event) === 'push'
    ? { ...run, event: 'push' }
    : run;
}

const encode = (value: string) =>
  encodeURIComponent(value).replaceAll('-', '%2D');
export function resultScope(path: string, event: string) {
  return encode(JSON.stringify([path, currentEvent(path, event)]));
}

const ownWorkflow = new Map([
  ['Typecheck', 'verify-typecheck.yml'],
  ['Lint', 'verify-lint.yml'],
  ['Other unit tests', 'verify-unit-tests.yml'],
  ['Contracts', 'verify-contracts.yml'],
]);

const RELEASE_JOURNEYS_JOB =
  'Journeys / Run bun run product/infrastructure/infra-secrets-server/scripts/secrets-run.ts --fixture -- bunx turbo run --continue=dependencies-successful --concurrency=2 --output-logs=errors-only @apps/stack#test:release-journeys:{0..2}';

function resultWorkflow(path: string, job: string): string {
  if (path !== dir + 'verify-source.yml') return path;
  return (
    dir + (ownWorkflow.get(job.split(' / ')[0] ?? '') ?? 'verify-source.yml')
  );
}

function resultEvent(path: string, event: string, job: string): string {
  return path === dir + 'verify-randomized-tests.yml' &&
    event === 'schedule' &&
    /^(?:fuzz|pbt-random) replay_seed /.test(job)
    ? 'workflow_dispatch'
    : event;
}

function resultJob(path: string, job: string): string {
  return path === dir + 'verify-release-journeys.yml' &&
    job === RELEASE_JOURNEYS_JOB
    ? 'Journeys / Run release journeys'
    : job;
}

function jobIdentifier(job: string): string {
  return sanitized(job) === job && job.length <= 240
    ? job
    : 'job-' + new Bun.CryptoHasher('sha256').update(job).digest('hex');
}

export function resultKey(path: string, event: string, job: string) {
  const workflow = resultWorkflow(path, job);
  const scope = resultScope(workflow, resultEvent(workflow, event, job));
  return scope + '.' + encode(jobIdentifier(resultJob(workflow, job)));
}

export function currentIssueKey(key: string | undefined) {
  if (!key) return;
  const boundary = key.indexOf('%5D.');
  if (boundary === -1) return;
  try {
    const pair: unknown = JSON.parse(
      decodeURIComponent(key.slice(0, boundary + 3))
    );
    if (!arrayOf(isString)(pair) || pair.length !== 2) return;
    const [path, event] = pair;
    if (!path || !event) return;
    const job = decodeURIComponent(key.slice(boundary + 4));
    return resultKey(path, event, observedWorkflow(path, event, job));
  } catch {
    return;
  }
}

export function sourceAttempt(run: Run): number {
  return Number(
    run.display_title?.match(
      /attempt (\d+) · source run \d+ · [a-f0-9]{40}$/
    )?.[1] ?? 1
  );
}

export const sourceJob = (workflow: string | undefined) =>
  'observer of ' + (workflow ?? 'an unnamed workflow');

function observedWorkflow(path: string, event: string, job: string) {
  if (event !== 'missing-observer' || !/^source run \d+/.test(job)) return job;
  const on = jsonRecordField(definition(path), 'on');
  const sources = jsonArrayField(
    jsonRecordField(on, 'workflow_run'),
    'workflows'
  );
  const only = sources?.length === 1 ? sources[0] : undefined;
  return isString(only) ? sourceJob(only) : job;
}

export function sanitized(value: string) {
  return value.replace(
    /(?:https?:\/\/|github_pat_|gh[pousr]_|AKIA|Bearer\s+|(?:token|password|secret|api[_-]?key)\s*[:=]\s*)\S+/gi,
    'redacted'
  );
}
