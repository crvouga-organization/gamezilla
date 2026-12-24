import { createHash } from 'node:crypto';
import {
  GOVERNANCE_FILE_CAP,
  MERGE_QUEUE_DEFERRAL,
  NIGHTLY_CEILING_SECONDS,
  NIGHTLY_DEFERRAL,
  PR_DEADLINE_SECONDS,
  VERIFY_CI_COMMAND,
} from './factory-limits';
import { reviewedFiles } from './governance-reviewed-files';
import { isNumber, isRecord } from './json-narrow';
import { reviewWorkflow } from './p10-config-policy';
import { runBodies } from './workflow-run-bodies';

export { reviewedFiles };

export const REQUIRED_GOVERNANCE_PATHS: readonly string[] = [
  ...reviewedFiles.keys(),
  'mise-tasks/ci-contracts',
  '.github/workflows/verify-pr.yml',
  '.github/workflows/ui-quality.yml',
  '.github/workflows/factory-scope.yml',
  '.github/workflows/deploy.yml',
  'platform/build/workspace-cli-harness/ci-budgets.json',
  'platform/build/workspace-cli-harness/scripts/ci-stage.ts',
  'platform/build/workspace-cli-harness/scripts/pr-selection.ts',
  'product/infrastructure/infra-shared/tofu/modules/repository/required-checks/factory-scope.json',
  'product/infrastructure/infra-shared/tofu/modules/repository/required-checks/verify-end.json',
];

export const RELEASE_CEILING_SECONDS = 300;

const STAGE_LIMITS: Readonly<Record<string, number>> = {
  pr: PR_DEADLINE_SECONDS,
  release: RELEASE_CEILING_SECONDS,
  nightly: NIGHTLY_CEILING_SECONDS,
};

export type GovernanceText = Readonly<Record<string, string | null>>;

const isReqCheck = (p: string): boolean =>
  p.includes('/required-checks/') && p.endsWith('.json');
const EXTRA_PROTECTED = ['pr-checks.yml', 'infra.yml', 'ci-failure-issues.yml'];
const isProtected = (p: string): boolean =>
  REQUIRED_GOVERNANCE_PATHS.includes(p) ||
  p === 'turbo.json' ||
  isReqCheck(p) ||
  EXTRA_PROTECTED.some((f) => p === `.github/workflows/${f}`);

export function isWatchedGovernanceFile(path: string): boolean {
  if (!reviewedFiles.has(path) && REQUIRED_GOVERNANCE_PATHS.includes(path))
    return true;
  return (
    (path.startsWith('.github/workflows/') && /\.ya?ml$/.test(path)) ||
    isReqCheck(path)
  );
}

export function governanceInvariantViolations(
  files: GovernanceText
): readonly string[] {
  const problems: string[] = [];
  for (const [path, text] of Object.entries(files)) {
    if (text === null) {
      if (isProtected(path))
        problems.push(`${path} was deleted or could not be read`);
      continue;
    }
    if (path.startsWith('.github/workflows/'))
      problems.push(...workflowSecretFailures(path, text));
    const digest = reviewedFiles.get(path);
    if (
      digest !== undefined &&
      !digest
        .split(' ')
        .includes(createHash('sha256').update(text).digest('hex'))
    )
      problems.push(path + ' requires a separately reviewed policy digest');
    problems.push(...criticalWorkflowErrors(path, text));
    problems.push(...fileViolations(path, text));
  }
  return problems;
}

function contractTaskValid(text: string): boolean {
  const commands = text
    .replaceAll(/\\\r?\n/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  return (
    commands.includes('set -euo pipefail') &&
    !commands.some((line) => /^(?:exit|return)\b/.test(line)) &&
    commands.some(
      (line) =>
        /^bun test\b/.test(line) &&
        line.includes('verify-coverage.test.ts') &&
        !/\|\||;\s*true\b/.test(line)
    ) &&
    commands.some(
      (line) =>
        /^(?:exec\s+)?bun(?:\s+run)?\s+(\S+)\s+--critical$/.exec(line)?.[1] ===
        'product/developer-tools/release-gate-harness/scripts/verify-coverage.ts'
    )
  );
}

const PR_REQUIRED = [
  /^  VERIFY_CI_STAGE: pr$/m,
  /^  VERIFY_PROFILE: release$/m,
  /^    shell: ci-budget-shell \{0\}/m,
];
const PR_FORBIDDEN = [
  /\b(?:VERIFY_TIME_LIMITS|VERIFY_DEPLOYMENT|QUINT_VERIFY_TIME_SCALE)\b/,
  /^\s*continue-on-error:\s*true\b/m,
  /^\s*if:\s*false\b/m,
];
const deadlinePattern = /^\s+VERIFY_DEADLINE_SECONDS:\s*['"]?(\d+)['"]?\s*$/gm;
const hasValidPrDeadline = (text: string): boolean => {
  const matches = [...text.matchAll(deadlinePattern)];
  return (
    text.match(/\bVERIFY_DEADLINE_SECONDS\b/g)?.length === 1 &&
    matches.length === 1 &&
    withinNumber(Number(matches[0]?.[1]), PR_DEADLINE_SECONDS)
  );
};
const prSettingsValid = (text: string): boolean =>
  PR_REQUIRED.every((rule) => rule.test(text)) &&
  PR_FORBIDDEN.every((rule) => !rule.test(text)) &&
  hasValidPrDeadline(text);
const verifyCiLine =
  /^\s*(?:exec\s+)?bun\b[^\n#|;&]*\bturbo-ci-run\.ts verify:ci\s*$/m;
const contractsLine = /^\s*(?:exec\s+)?bash\s+mise-tasks\/ci-contracts\s*$/m;
type YamlMap = Record<string, unknown>;
const jobSteps = (job: unknown): YamlMap[] =>
  isRecord(job) && Array.isArray(job['steps'])
    ? job['steps'].filter(isRecord)
    : [];
const hasStep = (job: unknown, pat: RegExp, needLimit = false): boolean =>
  jobSteps(job).some(
    (s) =>
      typeof s['run'] === 'string' &&
      pat.test(s['run']) &&
      (!needLimit ||
        (isRecord(s['env']) &&
          s['env']['VERIFY_DEADLINE_SECONDS'] !== undefined))
  );
const jobNeeds = (job: unknown): string[] => {
  const n = isRecord(job) ? job['needs'] : undefined;
  if (typeof n === 'string') return [n];
  return Array.isArray(n)
    ? n.filter((e): e is string => typeof e === 'string')
    : [];
};
const jobMentions = (job: unknown, needle: string): boolean =>
  jobSteps(job).some(
    (s) =>
      (typeof s['run'] === 'string' && s['run'].includes(needle)) ||
      (isRecord(s['env']) &&
        Object.values(s['env']).some(
          (v) => typeof v === 'string' && v.includes(needle)
        ))
  );
function parseWorkflowJobs(text: string): YamlMap | null {
  try {
    const wf: unknown = Bun.YAML.parse(text);
    return isRecord(wf) && isRecord(wf['jobs']) ? wf['jobs'] : null;
  } catch {
    return null;
  }
}
const isSingleRunnerEnd = (end: unknown): boolean =>
  isRecord(end) &&
  isRecord(end['env']) &&
  end['env']['VERIFY_PR_SHARD'] !== undefined;
const prVerdictValid = (jobs: YamlMap, needs: readonly string[]): boolean =>
  Boolean(
    jobs['verify-size'] &&
      jobs['verify-shards'] &&
      jobs['verify-end'] &&
      needs.includes('verify-size') &&
      needs.includes('verify-shards') &&
      jobMentions(jobs['verify-end'], 'needs.verify-shards.result')
  );
const prContractsValid = (
  jobs: YamlMap,
  needs: readonly string[],
  solo: boolean
): boolean =>
  jobs['verify-contracts'] !== undefined
    ? hasStep(jobs['verify-contracts'], contractsLine) &&
      needs.includes('verify-contracts') &&
      jobMentions(jobs['verify-end'], 'needs.verify-contracts.result') &&
      (!solo || hasStep(jobs['verify-end'], contractsLine))
    : hasStep(jobs['verify-shards'], contractsLine) &&
      (!solo || hasStep(jobs['verify-end'], contractsLine));
function prCoverageValid(text: string): boolean {
  const jobs = prSettingsValid(text) ? parseWorkflowJobs(text) : null;
  if (!jobs) return false;
  const endNeeds = jobNeeds(jobs['verify-end']);
  const solo = isSingleRunnerEnd(jobs['verify-end']);
  const gateValid =
    hasStep(jobs['verify-shards'], verifyCiLine, true) &&
    (!solo || hasStep(jobs['verify-end'], verifyCiLine, true));
  return (
    prVerdictValid(jobs, endNeeds) &&
    gateValid &&
    prContractsValid(jobs, endNeeds, solo)
  );
}

function criticalWorkflowErrors(path: string, text: string): string[] {
  if (path === 'mise-tasks/ci-contracts' && !contractTaskValid(text))
    return [
      'CI contracts must run required tests and critical coverage with error propagation',
    ];
  if (path === '.github/workflows/verify-pr.yml' && !prCoverageValid(text))
    return [
      `PR verification must enforce CI contracts and run ${VERIFY_CI_COMMAND} for code changes`,
    ];
  return [];
}

function fileViolations(path: string, text: string): readonly string[] {
  if (path === '.github/workflows/factory-scope.yml')
    return factoryScopeViolations(text);
  if (path === '.github/workflows/deploy.yml') return deployViolations(text);
  if (path === 'platform/build/workspace-cli-harness/ci-budgets.json')
    return budgetViolations(text, path);
  if (path === 'platform/build/workspace-cli-harness/scripts/ci-stage.ts')
    return prTaskViolations(text);
  if (path === 'platform/build/workspace-cli-harness/scripts/pr-selection.ts')
    return selectionViolations(text);
  if (path.includes('/required-checks/') && path.endsWith('.json'))
    return requiredCheckViolations(path, text);
  return [];
}

function readsSecrets(root: unknown): boolean {
  const nodes: unknown[] = [root];
  const maxExpandedNodes = 50000;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (typeof node === 'string' && /\$\{\{[\s\S]*?\bsecrets\b/i.test(node))
      return true;
    if (isRecord(node) && Object.hasOwn(node, 'secrets')) return true;
    const children: unknown[] = Array.isArray(node)
      ? node
      : isRecord(node)
        ? Object.values(node)
        : [];
    if (nodes.length + children.length > maxExpandedNodes) return true;
    nodes.push(...children);
  }
  return false;
}

const MOBILE = '.github/workflows/mobile.yml';
const INTERNAL_SIGNING =
  "github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')";
const PRODUCTION_SIGNING =
  "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && !inputs.testflight_only && inputs.promote_play_version_code != ''";

function signingPermissions(
  permissions: unknown,
  required: readonly string[]
): boolean {
  return (
    isRecord(permissions) &&
    permissions['contents'] === 'read' &&
    Object.keys(permissions).length === required.length + 1 &&
    required.every((name) => permissions[name] === 'write')
  );
}

function mobileAccess(id: string, job: unknown): boolean {
  if (!isRecord(job)) return false;
  const permissions = job['permissions'];
  if (id === 'mobile-play-promote')
    return (
      job['environment'] === 'mobile-production' &&
      job['if'] === PRODUCTION_SIGNING &&
      signingPermissions(permissions, ['id-token']) &&
      !readsSecrets(job)
    );
  if (['mobile-play', 'mobile-testflight'].includes(id))
    return (
      job['environment'] === 'mobile-internal' &&
      job['if'] === INTERNAL_SIGNING &&
      signingPermissions(permissions, [
        'id-token',
        'attestations',
        'artifact-metadata',
      ])
    );
  return permissions === undefined && !readsSecrets(job);
}

function mobilePolicy(
  settings: Readonly<Record<string, unknown>>,
  jobs: unknown,
  events: readonly string[]
): string[] {
  const permissions = settings['permissions'];
  if (
    !isRecord(permissions) ||
    permissions['contents'] !== 'read' ||
    Object.keys(permissions).length !== 1
  )
    return ['Mobile build permissions must be read-only'];
  if (
    !isRecord(jobs) ||
    !events.includes('pull_request') ||
    !events.every((event) =>
      ['pull_request', 'push', 'schedule', 'workflow_dispatch'].includes(event)
    )
  )
    return ['Unexpected mobile triggers or missing jobs'];
  return Object.entries(jobs)
    .filter(([id, job]) => !mobileAccess(id, job))
    .map(([id]) => 'Unauthorized mobile job access: ' + id);
}

function secretJobs(path: string, jobs: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(jobs)) return problems;
  for (const [id, job] of Object.entries(jobs)) {
    if (readsSecrets(job))
      problems.push(path + ' references secrets in pull request job ' + id);
  }
  return problems;
}

function workflowSecretFailures(path: string, text: string): string[] {
  try {
    const workflow: unknown = Bun.YAML.parse(text);
    if (!isRecord(workflow)) return [path + ' is not a workflow mapping'];
    const { jobs, ...settings } = workflow;
    const review = reviewWorkflow(path, settings, jobs);
    if (!review) return [];
    const problems = review.problems;
    if (path === MOBILE)
      problems.push(...mobilePolicy(settings, jobs, review.events));
    else problems.push(...secretJobs(path, jobs));
    if (readsSecrets(settings))
      problems.push(path + ' exposes secrets outside jobs');
    return problems;
  } catch {
    return [path + ' could not be parsed for secret access'];
  }
}

function factoryScopeViolations(text: string): readonly string[] {
  const problems: string[] = [];
  if (!text.includes('pull_request_target'))
    problems.push('factory-scope must keep pull_request_target');
  if (
    ['isBot' + 'Author', "=== '" + 'Bot' + "'", '[' + 'bot' + ']'].some(
      (literal) => text.includes(literal)
    )
  )
    problems.push('factory-scope must judge every author');
  if (
    [
      'reviewEvidence(latest,',
      'pulls.listReviews',
      'contributors.has(id)',
    ].some((key) => !text.includes(key))
  )
    problems.push('Independent review gate is missing.');
  if (
    !text.includes('if (hits.length > ' + String(GOVERNANCE_FILE_CAP) + ') {')
  )
    problems.push('Governance path cap must remain active');
  if (!text.includes('pulls.listFiles'))
    problems.push('factory-scope must list changed files');
  if (!text.includes('repos.getContent'))
    problems.push('factory-scope must read proposed governance files');
  if (!text.includes('allow-governance-change'))
    problems.push(
      'factory-scope must record that allow-governance-change does not skip checks'
    );
  if (text.includes('actions/checkout'))
    problems.push('factory-scope must not check out pull request code');
  return problems;
}

function hasArtifactApproval(text: string): boolean {
  const integrity =
    text.split('\n  release-integrity:')[1]?.split('\n  release-promote:')[0] ??
    '';
  return runBodies(integrity).some((body) =>
    [
      'factory%2Fartifact',
      '.external_id == $record',
      'sha256sum --check --status',
      '--arg record "sha256:$RECORD_SHA256"',
    ].every((token) => body.includes(token))
  );
}

function deployViolations(text: string): readonly string[] {
  const problems: string[] = [];
  if (!hasArtifactApproval(text))
    problems.push('Missing independent artifact identity check.');
  if (!text.includes('\n  release-integrity:'))
    problems.push('deploy.yml is missing release-integrity');
  const jobBody = (name: string) =>
    text.split('\n  ' + name + ':')[1]?.split(/\n  [\w-]+:/)[0];
  const promotion = 'release-integrity, release-build, release-data';
  const requires = {
    'release-data': 'release-integrity',
    'release-promote': promotion,
    'release-promote-migration': promotion,
  };
  for (const [job, needs] of Object.entries(requires)) {
    const lines = jobBody(job)?.split('\n');
    if (!lines?.includes('    needs: [' + needs + ']'))
      problems.push(job + ' must need release-integrity');
  }
  for (const job of ['release-recover', 'deploy-rollback']) {
    const body = jobBody(job);
    if (!body || body.includes('factory-paused'))
      problems.push(job + ' must stay available while the factory is paused');
  }
  return problems;
}

function budgetViolations(text: string, path: string): readonly string[] {
  const parsed = parsedBudget(text);
  if (typeof parsed === 'string') return [path + ' ' + parsed];
  return budgetLimitViolations(path, parsed);
}

function parsedBudget(text: string): Record<string, unknown> | string {
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : 'is not an object';
  } catch {
    return 'is not valid JSON';
  }
}

function budgetLimitViolations(
  path: string,
  parsed: Record<string, unknown>
): readonly string[] {
  const problems: string[] = [];
  const mandated = parsed['mandatedMaxSeconds'];
  const stages = parsed['stages'];
  if (!isRecord(mandated))
    problems.push(`${path} is missing mandatedMaxSeconds`);
  if (!isRecord(stages)) problems.push(`${path} is missing stages`);
  for (const [stage, limit] of Object.entries(STAGE_LIMITS)) {
    if (isRecord(mandated) && !withinNumber(mandated[stage], limit))
      problems.push(
        `${path} mandatedMaxSeconds.${stage} exceeds ${String(limit)}`
      );
    if (!isRecord(stages)) continue;
    const config = stages[stage];
    if (!isRecord(config) || !withinNumber(config['ceilingSeconds'], limit))
      problems.push(
        `${path} stages.${stage}.ceilingSeconds exceeds ${String(limit)}`
      );
  }
  problems.push(...requiredCheckNameViolations(path, parsed['requiredChecks']));
  return problems;
}

function withinNumber(value: unknown, limit: number): boolean {
  if (!isNumber(value) || !Number.isSafeInteger(value)) return false;
  return value > 0 && value <= limit;
}

function requiredCheckNameViolations(
  path: string,
  checks: unknown
): readonly string[] {
  if (
    isRecord(checks) &&
    checks['verify:end'] === 'verify-pr.yml' &&
    checks['factory-scope'] === 'factory-scope.yml'
  )
    return [];
  return [`${path} required checks must keep verify:end and factory-scope`];
}

function prTaskViolations(text: string): readonly string[] {
  const match = /export const PR_TASKS\b[\s\S]*?=\s*\[([\s\S]*?)\];/.exec(text);
  if (match === null) return ['ci-stage.ts is missing PR_TASKS'];
  const body = match[1] ?? '';
  const problems: string[] = [];
  for (const token of ["'tc'", "'lint'", "'test'", 'verify:secrets']) {
    if (!body.includes(token)) problems.push(`PR_TASKS must include ${token}`);
  }
  return problems;
}

function selectionViolations(text: string): readonly string[] {
  const problems: string[] = [];
  if (text.includes(MERGE_QUEUE_DEFERRAL))
    problems.push(
      `pr selection must not defer tasks to ${MERGE_QUEUE_DEFERRAL}`
    );
  if (!text.includes(NIGHTLY_DEFERRAL))
    problems.push(`pr selection must name the ${NIGHTLY_DEFERRAL}`);
  return problems;
}

function requiredCheckViolations(
  path: string,
  text: string
): readonly string[] {
  const check = parsedBudget(text);
  if (typeof check === 'string' || check['integration_id'] !== 15368)
    return [`${path} must pin GitHub Actions`];
  if (path.endsWith('/factory-scope.json'))
    return check['context'] === 'factory-scope'
      ? []
      : ['factory-scope required check was renamed'];
  if (path.endsWith('/verify-end.json'))
    return check['context'] === 'verify:end'
      ? []
      : ['verify:end required check was renamed'];
  if (path.endsWith('/pr-checks.json'))
    return check['context'] === 'pr-checks'
      ? []
      : ['pr-checks required check was renamed'];
  return [`${path} would add a required check`];
}
