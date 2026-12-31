import { arrayOf, isString } from './checked-shape';
import type { Run } from './workflow-evidence';

const previous = new Map([
  ['answers-publication', 'deploy-public-answers'],
  ['architecture', 'verify-architecture'],
  ['availability', 'verify-availability'],
  ['behavior', 'verify-behavioral-tests'],
  ['billing-sync', 'ops-billing-sync'],
  ['browser-contracts', 'verify-browser-contracts'],
  ['browser', 'verify-browser-journeys'],
  ['code-scanning', 'verify-code-scanning'],
  ['companion-audio', 'deploy-companion-audio'],
  ['competitive', 'ops-competitive-intelligence'],
  ['contracts', 'verify-contracts'],
  ['cost', 'verify-cost'],
  ['coverage', 'verify-coverage-and-formal-models'],
  ['database-performance', 'verify-database-performance'],
  ['dependency-security', 'verify-dependency-security'],
  ['deploy', 'deploy-web'],
  ['diagnostics', 'ops-diagnostics'],
  ['exploratory-health', 'verify-exploratory-health'],
  ['exploratory-testing', 'verify-exploratory-testing'],
  ['failure-reconciliation', 'ops-failure-reconciliation'],
  ['full-contracts', 'verify-full-contracts'],
  ['full-unit-tests', 'verify-full-unit-tests'],
  ['games', 'verify-game-tests'],
  ['generated', 'verify-generated-files'],
  ['health', 'verify-health'],
  ['indexes', 'deploy-database-indexes'],
  ['infra-drift', 'verify-infrastructure-drift'],
  ['infra', 'deploy-infrastructure'],
  ['journeys', 'verify-release-journeys'],
  ['lint', 'verify-lint'],
  ['live-journeys', 'verify-live-journeys'],
  ['mobile-ota', 'deploy-mobile-ota'],
  ['mobile-tests', 'verify-mobile-tests'],
  ['mobile', 'deploy-mobile'],
  ['performance', 'verify-performance'],
  ['planetscale-insights', 'ops-database-insights'],
  ['populate', 'deploy-puzzle-data'],
  ['postgres', 'verify-database-compatibility'],
  ['prod-sql', 'ops-production-sql'],
  ['production-smoke', 'verify-production-smoke'],
  ['random', 'verify-randomized-tests'],
  ['regression-testing', 'verify-regression-testing'],
  ['release-integrity', 'verify-release-integrity'],
  ['release-maintenance', 'deploy-catalog'],
  ['repository-policy', 'verify-repository-policy'],
  ['restore-drill', 'verify-restore-drill'],
  ['schema', 'verify-schema-evolution'],
  ['secret-scanning', 'verify-secret-scanning'],
  ['security-alerts', 'ops-security-alerts'],
  ['slo', 'verify-service-objectives'],
  ['specifications', 'verify-specifications'],
  ['storybook', 'verify-component-diagnostics'],
  ['typecheck-cache', 'verify-typecheck-cache'],
  ['typecheck', 'verify-typecheck'],
  ['ui-quality', 'verify-ui-quality'],
  ['unit-tests', 'verify-fast-unit-tests'],
  ['visual', 'verify-visual-regression'],
  ['voice-publication', 'deploy-voice-recordings'],
  ['walkthroughs', 'verify-experience-walkthroughs'],
  ['worker-bundle', 'verify-worker-bundle'],
  ['workflow-security', 'verify-workflow-security'],
]);
const dir = '.github/workflows/';
function currentPath(path: string) {
  const file = /^\.github\/workflows\/([a-z-]+)\.yml$/.exec(path)?.[1];
  const name = file && previous.get(file);
  const current = name ? dir + name + '.yml' : path;
  return /\/verify-(?:architecture|contracts|fast-unit-tests|full-contracts|full-unit-tests|game-tests|generated-files|lint|specifications|typecheck|typecheck-cache|worker-bundle|workflow-security)\.yml$/.test(
    current
  )
    ? dir + 'verify-source.yml'
    : current;
}

function currentEvent(path: string, event: string) {
  return /\/verify-(?:source|behavioral-tests|schema-evolution|secret-scanning|version-skew)\.yml$/.test(
    path
  ) &&
    (event === 'workflow_dispatch' || event === 'schedule')
    ? 'push'
    : event;
}

export function currentRun(run: Run): Run {
  const path = currentPath(run.path);
  return { ...run, path, event: currentEvent(path, run.event) };
}

const splitJobs = new Map([
  [
    'verify-exploratory-testing.yml:exploratory-testing:findings',
    'ops-exploratory-findings.yml',
  ],
  [
    'verify-regression-testing.yml:regression-testing:resolve',
    'ops-regression-findings.yml',
  ],
  ['deploy-web.yml:Roll production back', 'repair-rollback.yml'],
  ['verify-production-smoke.yml:Recovery', 'repair-production.yml'],
  ['verify-production-smoke.yml:Verify recovery', 'verify-recovery.yml'],
  [
    'deploy-mobile-ota.yml:Verify published mobile archive',
    'verify-mobile-ota.yml',
  ],
]);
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
  const target = splitJobs.get(path.slice(dir.length) + ':' + job);
  const scope = target
    ? resultScope(
        dir + target,
        target === 'repair-rollback.yml' ? 'workflow_dispatch' : 'workflow_run'
      )
    : resultScope(path, event);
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
    return resultKey(
      currentPath(path),
      event,
      decodeURIComponent(key.slice(boundary + 4))
    );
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
