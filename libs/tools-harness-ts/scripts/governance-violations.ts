import { createHash } from 'node:crypto';
import {
  GOVERNANCE_FILE_CAP,
  MERGE_QUEUE_DEFERRAL,
  NIGHTLY_CEILING_SECONDS,
  NIGHTLY_DEFERRAL,
  PR_DEADLINE_SECONDS,
  VERIFY_CI_COMMAND,
} from './factory-limits';
import { isNumber, isRecord } from './json-narrow';
import { reviewWorkflow } from './p10-config-policy';
import { runBodies } from './workflow-run-bodies';

export const reviewedFiles: ReadonlyMap<string, string> = new Map(
  Object.entries({
    '.github/workflows/verify-pr.yml':
      'be0bf6306f08a55b453fa00cdd0516b03cedf4cf68289013e1d88c493e5b1e3f',
    '.github/workflows/verify-merge-queue.yml':
      '9946ff55c353ca7cf8128171e82b488011e1ffe0b02c25c5641f322c11fc27e6',
    '.github/workflows/ui-quality.yml':
      'bc731c1cddc6206251640c59517644db79540cf6f96403d6f041ae2d78c237f6',
    'tsconfig.base.json':
      '86ccdd47f204350f34920f2b5afd0b11407b1127c4741144530c0f79213fa8d0',
    'oxlint.config.mts':
      '216b9376384adfbbb7b4338fd078330296ab8f173e78133410ec8a377d7d1232',
    'biome.json':
      '408873ad7181abb3cd00fd64f3961a7bc01539d027f119211d1f328484a26e96',
    'libs/tools-harness-ts/port/solid-scope.json':
      'ede103a43ce6b6a0a06f55b55ba9b5df5b627cc0e96a0f2734f1f82dda6aab0b',
    'libs/tools-harness-ts/scripts/lint-package.ts':
      '70d509dd67ed20595aef1c4d179b9e56c2664adbb66d5b220035f709437ef255 e15d1456ea759c1e32db44386989c4f120e2656b56e1cf99baf4ecce7429d27e',
    'libs/tools-harness-ts/scripts/p10-policy.ts':
      '3533e0cdfc24032468571efcf0be514bb0561455d47ea8d8163c2a41023f705d',
    'libs/tools-harness-ts/scripts/source-comments.ts':
      '57bfe03d962d7d22821afa821ebf99f094f99fe10e84894fa6a638953c0aa796',
    'libs/tools-harness-ts/scripts/p10-config-policy.ts':
      '5ff54907bedb610b2f38827850492ee0f81abfcb7983e809d7ef842a5c9bfa36 403d6431a6673aa04ded30071320696c626cdb2c2c940473e6c0aaee04ddc27d',
    'libs/tools-harness-ts/scripts/coverage-thresholds.ts':
      'a54f635dbd0f69279e9624ff549dcef895beb48172d87fc1de8265e4de080dc1 074db8878eb0b0107339a67afa258cae8cd86793ba62ca2a82b841a760913b90',
    'libs/tools-harness-ts/scripts/verify-coverage.ts':
      'ea2ad7b1c803d0af05207901a823467be0696820615000586d25451774ba0062',
  })
);

export const REQUIRED_GOVERNANCE_PATHS: readonly string[] = [
  ...reviewedFiles.keys(),
  'mise-tasks/ci-contracts',
  '.github/workflows/factory-scope.yml',
  '.github/workflows/deploy.yml',
  'libs/tools-harness-ts/ci-budgets.json',
  'libs/tools-harness-ts/scripts/ci-stage.ts',
  'libs/tools-harness-ts/scripts/pr-selection.ts',
  'libs/infra-shared-ts/tofu/modules/repository/required-checks/factory-scope.json',
  'libs/infra-shared-ts/tofu/modules/repository/required-checks/verify-end.json',
];

export const RELEASE_CEILING_SECONDS = 300;

const STAGE_LIMITS: Readonly<Record<string, number>> = {
  pr: PR_DEADLINE_SECONDS,
  release: RELEASE_CEILING_SECONDS,
  nightly: NIGHTLY_CEILING_SECONDS,
};

export type GovernanceText = Readonly<Record<string, string | null>>;

export function isWatchedGovernanceFile(path: string): boolean {
  if (!reviewedFiles.has(path) && REQUIRED_GOVERNANCE_PATHS.includes(path))
    return true;
  if (
    path.startsWith('.github/workflows/') &&
    (path.endsWith('.yml') || path.endsWith('.yaml'))
  )
    return true;
  return path.includes('/required-checks/') && path.endsWith('.json');
}

export function governanceInvariantViolations(
  files: GovernanceText
): readonly string[] {
  const problems: string[] = [];
  for (const [path, text] of Object.entries(files)) {
    if (text === null) {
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

const requiredSuites = [
  'factory-readiness verify-coverage p10-config-policy bun-test-batches in-process-default',
  'ci-budgets ci-duration workflow-budget-policy workflow-deadline workflow-pr-sizing',
  'verify-nightly-workflow workflow-cache coverage-worker-scheduling mise-setup-cache nightly-game-spec-turn',
  'chrome-for-testing nightly-visual-guard ci-stage verify-profile turbo-ci-plan',
  'turbo-ci-balance workflow-remote pr-selection verify-pr-preflight verify-nightly-verdict',
  'workflow-caller-permissions ci-artifacts',
]
  .join(' ')
  .split(' ');

function contractTaskValid(text: string): boolean {
  const commands = text
    .replaceAll(/\\\r?\n/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  const tests = commands[2] ?? '';
  const suites = tests.split(/ +/).slice(2);
  return (
    commands.length === 5 &&
    commands[0] === 'set -euo pipefail' &&
    commands[1] ===
      'cd "${MISE_PROJECT_ROOT:-$PWD}/libs/tools-harness-ts/scripts"' &&
    /^bun test(?: +\.\/[a-z0-9-]+\.test\.ts)+$/.test(tests) &&
    requiredSuites.every((name) => suites.includes('./' + name + '.test.ts')) &&
    new Set(suites).size === suites.length &&
    commands[3] === 'cd ../../..' &&
    commands[4] ===
      'exec bun libs/tools-harness-ts/scripts/verify-coverage.ts --critical'
  );
}

const CRITICAL_WORKFLOW_STEPS = {
  contracts: `&contracts
        name: Enforce CI contracts
        if: startsWith(env.VERIFY_PR_SHARD, '1/') && steps.scope.outputs.docs != 'true'
        run: bash mise-tasks/ci-contracts`,
  coverage: [
    'name: Enforce per-package critical coverage and mutation tests',
    '        env:',
    '          PR_BASE: ${{ github.event.merge_group.base_sha }}',
    '          PR_HEAD: ${{ github.event.merge_group.head_sha }}',
    '        run: bun libs/tools-harness-ts/scripts/verify-coverage.ts --critical',
  ].join('\n'),

  verdict: [
    'name: Require full merge-queue verification verdict',
    '        env:',
    '          CRITICAL_RESULT: ${{ needs.verify-critical.result }}',
    '          VERIFY_RESULT: ${{ needs.verify.result }}',
    '        run: |',
    '          if [[ "$VERIFY_RESULT" != "success" || "$CRITICAL_RESULT" != "success" ]]; then',
    '            echo "::error::Full merge-queue verification failed (full: ${VERIFY_RESULT}, critical: ${CRITICAL_RESULT})."',
    '            exit 1',
    '          fi',
  ].join('\n'),
} as const;

function requiredStep(job: string, expected: string): boolean {
  const steps = job
    .split(/^      - /m)
    .slice(1)
    .map((step) => step.trimEnd());
  return (
    !/^ +['"]?continue-on-error['"]?\s*:/m.test(job) &&
    steps.filter((step) => step === expected).length === 1
  );
}

function queueCoverageValid(text: string): boolean {
  const critical =
    text.split(/^  verify-critical:$/m)[1]?.split(/^  \S/m)[0] ?? '';
  const verdict = text.split(/^  verify-end:$/m)[1]?.split(/^  \S/m)[0] ?? '';
  return (
    /^  merge_group:$/m.test(text) &&
    !/^    ['"]?if['"]?\s*:/m.test(critical) &&
    /^    needs: \[verify, verify-critical\]$/m.test(verdict) &&
    /^    if: always\(\)$/m.test(verdict) &&
    requiredStep(critical, CRITICAL_WORKFLOW_STEPS.coverage) &&
    requiredStep(verdict, CRITICAL_WORKFLOW_STEPS.verdict) &&
    requiredStep(verdict, '*merge-admission')
  );
}

const prOverrides =
  /\b(?:VERIFY_TIME_LIMITS|VERIFY_DEPLOYMENT|QUINT_VERIFY_TIME_SCALE)\b/;
function prSettingsValid(text: string): boolean {
  return (
    /^  VERIFY_CI_STAGE: pr$/m.test(text) &&
    /^  VERIFY_PROFILE: release$/m.test(text) &&
    !prOverrides.test(text) &&
    text.match(/\bVERIFY_DEADLINE_SECONDS\b/g)?.length === 1
  );
}

function prCoverageValid(text: string): boolean {
  const shards = text.split(/^  verify-shards:$/m)[1]?.split(/^  \S/m)[0] ?? '';
  const verdict = text.split(/^  verify-end:$/m)[1]?.split(/^  \S/m)[0] ?? '';
  return (
    /^    if: needs\.verify-size\.outputs\.shards != '\[1\]'$/m.test(shards) &&
    /^    if: always\(\) && !cancelled\(\)$/m.test(verdict) &&
    /^    needs: \[verify-size, verify-shards\]$/m.test(verdict) &&
    prSettingsValid(text) &&
    runBodies(shards).some((body) =>
      body.trimEnd().endsWith(VERIFY_CI_COMMAND)
    ) &&
    requiredStep(shards, CRITICAL_WORKFLOW_STEPS.contracts) &&
    requiredStep(verdict, '*contracts')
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
  if (
    path === '.github/workflows/verify-merge-queue.yml' &&
    !queueCoverageValid(text)
  )
    return ['Merge verdict requires successful full and critical verification'];
  return [];
}

function fileViolations(path: string, text: string): readonly string[] {
  if (path === '.github/workflows/factory-scope.yml')
    return factoryScopeViolations(text);
  if (path === '.github/workflows/deploy.yml') return deployViolations(text);
  if (path === 'libs/tools-harness-ts/ci-budgets.json')
    return budgetViolations(text, path);
  if (path === 'libs/tools-harness-ts/scripts/ci-stage.ts')
    return prTaskViolations(text);
  if (path === 'libs/tools-harness-ts/scripts/pr-selection.ts')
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
  return [`${path} would add a required check`];
}
