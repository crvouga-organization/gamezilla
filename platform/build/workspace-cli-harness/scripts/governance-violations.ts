import { createHash } from 'node:crypto';
import { missingGovernanceFile } from './governance-paths';
import { reviewedFiles } from './governance-reviewed-files';
import { isRecord } from './json-narrow';
import { reviewWorkflow } from './p10-config-policy';

export { isWatchedGovernanceFile } from './governance-paths';
export { reviewedFiles };

export type GovernanceText = Readonly<Record<string, string | null>>;

export function governanceInvariantViolations(
  files: GovernanceText,
  renames?: ReadonlyMap<string, string>
): readonly string[] {
  const problems: string[] = [];
  for (const [path, text] of Object.entries(files)) {
    if (text === null) {
      const issue = missingGovernanceFile(path, renames?.get(path));
      if (issue) problems.push(issue);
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

function criticalWorkflowErrors(path: string, text: string): string[] {
  if (path === 'mise-tasks/ci-contracts' && !contractTaskValid(text))
    return [
      'CI contracts must run required tests and critical coverage with error propagation',
    ];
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

const MOBILE = '.github/workflows/deploy-mobile.yml';
const INTERNAL_SIGNING =
  "github.ref == 'refs/heads/main' && !inputs.promote_play_version_code";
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

function verifiesDistribution(verify: unknown): boolean {
  return (
    isRecord(verify) &&
    verify['run'] ===
      'node .github/actions/mobile-release/upload-ios.mjs verify' &&
    isRecord(verify['env']) &&
    verify['env']['ASC_KEY_P8_B64'] === '${{ secrets.ASC_KEY_P8_B64 }}' &&
    !readsSecrets([
      {
        ...verify,
        env: { ...verify['env'], ASC_KEY_P8_B64: undefined },
      },
    ])
  );
}

function internalVerification(job: Readonly<Record<string, unknown>>): boolean {
  return (
    job['needs'] === 'mobile-testflight' &&
    job['if'] === undefined &&
    job['environment'] === 'mobile-internal' &&
    job['permissions'] === undefined
  );
}

function availabilityAccess(
  job: Readonly<Record<string, unknown>>,
  parent: unknown
): boolean {
  if (!isRecord(parent) || parent['if'] !== INTERNAL_SIGNING) return false;
  if (!internalVerification(job)) return false;
  const signedSteps = parent['steps'];
  if (!Array.isArray(signedSteps)) return false;
  const steps = job['steps'];
  if (!Array.isArray(steps) || steps.length !== 3) return false;
  const [checkout, number, verify]: unknown[] = steps;
  return (
    JSON.stringify(steps.slice(0, 2)) ===
      JSON.stringify(signedSteps.slice(0, 2)) &&
    !readsSecrets([checkout, number, { ...job, steps: [] }]) &&
    verifiesDistribution(verify)
  );
}

function productionAccess(job: Readonly<Record<string, unknown>>): boolean {
  return (
    job['environment'] === 'mobile-production' &&
    job['if'] === PRODUCTION_SIGNING &&
    signingPermissions(job['permissions'], ['id-token']) &&
    !readsSecrets(job)
  );
}

function mobileAccess(id: string, job: unknown, parent: unknown): boolean {
  if (!isRecord(job)) return false;
  const permissions = job['permissions'];
  if (id === 'testflight-availability') return availabilityAccess(job, parent);
  if (id === 'mobile-play-promote') return productionAccess(job);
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
    !events.every((event) => ['push', 'workflow_dispatch'].includes(event))
  )
    return ['Unexpected mobile triggers or missing jobs'];
  return Object.entries(jobs)
    .filter(([id, job]) => !mobileAccess(id, job, jobs['mobile-testflight']))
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
