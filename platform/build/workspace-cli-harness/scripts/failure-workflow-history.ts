import { arrayOf, isString } from './checked-shape';
import type { Run } from './workflow-evidence';

const dir = '.github/workflows/';
function currentEvent(path: string, event: string) {
  return /\/verify-(?:source|behavioral-tests|schema-evolution|secret-scanning|version-skew)\.yml$/.test(
    path
  ) &&
    (event === 'workflow_dispatch' || event === 'schedule')
    ? 'push'
    : event;
}

export function currentRun(run: Run): Run {
  return { ...run, event: currentEvent(run.path, run.event) };
}

const encode = (value: string) =>
  encodeURIComponent(value).replaceAll('-', '%2D');
export function resultScope(path: string, event: string) {
  return encode(JSON.stringify([path, currentEvent(path, event)]));
}

export function resultKey(path: string, event: string, job: string) {
  if (
    path === dir + 'verify-randomized-tests.yml' &&
    event === 'schedule' &&
    /^(?:fuzz|pbt-random) replay_seed /.test(job)
  )
    event = 'workflow_dispatch';
  const scope = resultScope(path, event);
  const identifier =
    sanitized(job) === job && job.length <= 240
      ? job
      : 'job-' + new Bun.CryptoHasher('sha256').update(job).digest('hex');
  return scope + '.' + encode(identifier);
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
    return resultKey(path, event, decodeURIComponent(key.slice(boundary + 4)));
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

export function sourceJob(id: string, attempt: number) {
  return 'source run ' + id + (attempt === 1 ? '' : ' attempt ' + attempt);
}

export function sanitized(value: string) {
  return value.replace(
    /(?:https?:\/\/|github_pat_|gh[pousr]_|AKIA|Bearer\s+|(?:token|password|secret|api[_-]?key)\s*[:=]\s*)\S+/gi,
    'redacted'
  );
}
