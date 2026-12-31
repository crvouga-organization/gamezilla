// @io-wall-ok timers filesystem process
import { appendFileSync, readFileSync } from 'node:fs';
import { probeLabel } from '../src/canary.ts';
import {
  type Deployment,
  deploymentsOf,
  latestDeployment,
  scheduledCrons,
  sha256,
  validateCandidate,
  verifiedUpload,
} from '../src/cloudflare-wire.ts';
import { missingOpeningParts, openingStatus } from '../src/opening.ts';
import { COMMIT_SHA, parseCrons, sameCrons } from '../src/promotion.ts';
import {
  candidateHealthUrls,
  type HealthPorts,
  PROMOTION_SMOKE_POLICY,
  RECOVERY_SMOKE_POLICY,
  smokeCheck,
} from '../src/release-health.ts';
import { writeLine } from './cli-runtime.ts';

import {
  type CloudflareCall,
  cloudflare,
  healthy,
  productTargets,
  required,
  rollback,
  rollbackTarget,
} from './rollback.ts';

export type Recovery =
  | { readonly action: 'none' }
  | {
      readonly action: 'rolled-back';
      readonly from: string | undefined;
      readonly to: string;
    };

type RecoveryOptions = {
  readonly call: CloudflareCall;
  readonly accountId: string;
  readonly workerName: string;
  readonly healthUrls: readonly string[];
  readonly ports: HealthPorts;
  readonly commit: string;
  readonly versionId: string;
  readonly previous?: string;
  readonly manifest: string;
};

function ownsFullDeployment(
  newest: Deployment,
  options: RecoveryOptions
): boolean {
  return (
    newest.versions.length === 1 &&
    newest.annotations?.['workers/message'] === options.commit &&
    newest.versions[0]?.version_id === options.versionId
  );
}

export async function recover(options: RecoveryOptions): Promise<Recovery> {
  if (!COMMIT_SHA.test(options.commit))
    throw new Error('Invalid recovery commit');
  const path = `/accounts/${options.accountId}/workers/scripts/${options.workerName}/deployments`;
  const history = deploymentsOf(await options.call('GET', path));
  const newest = latestDeployment(history);
  if (!newest || newest.versions.length !== 1)
    throw new Error(
      'Cannot establish production traffic from an empty history or an unattributed split.'
    );
  if (!ownsFullDeployment(newest, options)) return { action: 'none' };
  const target = options.previous ?? rollbackTarget(history);
  if (!target) throw new Error('Missing eligible previous production version');
  const result = await rollback({
    call: options.call,
    accountId: options.accountId,
    workerName: options.workerName,
    expectedDeployment: newest,
    versionId: target,
  });
  return { action: 'rolled-back', ...result };
}

export async function confirmRecovery(
  ports: HealthPorts,
  healthUrls: readonly string[]
): Promise<void> {
  const failed = await smokeCheck(ports, healthUrls, RECOVERY_SMOKE_POLICY);
  if (failed.length)
    throw new Error(
      `Recovery failed: ${failed.map(probeLabel).join(', ')} does not answer ok`
    );
}

export async function inspect(
  options: RecoveryOptions
): Promise<'healthy' | 'unhealthy' | 'superseded'> {
  const path = `/accounts/${options.accountId}/workers/scripts/${options.workerName}/deployments`;
  const active = async () =>
    latestDeployment(deploymentsOf(await options.call('GET', path)));
  const current = await active();
  if (!current || current.versions.length !== 1)
    throw new Error('Cannot establish production traffic');
  if (!ownsFullDeployment(current, options)) return 'superseded';
  const failures = await smokeCheck(
    options.ports,
    candidateHealthUrls(options),
    PROMOTION_SMOKE_POLICY
  );
  if (!failures.length) return 'healthy';
  const latest = await active();
  return latest && ownsFullDeployment(latest, options)
    ? 'unhealthy'
    : 'superseded';
}

async function inspectRelease(
  options: RecoveryOptions,
  artifact: string
): Promise<void> {
  const { workerName, versionId, commit, manifest } = options;
  const status = await inspect(options);
  if (status === 'unhealthy') {
    appendFileSync(required('GITHUB_OUTPUT'), 'unhealthy=true\n');
    throw new Error('The deployed version failed production smoke tests');
  }
  if (status === 'superseded') {
    writeLine('Candidate does not own production traffic.');
    return;
  }
  appendFileSync(required('GITHUB_OUTPUT'), 'live=true\n');
  const path = `/accounts/${options.accountId}/workers/scripts/${workerName}`;
  validateCandidate(
    { versionId, commit, manifest, artifact },
    { version: await options.call('GET', path + '/versions/' + versionId) }
  );
  const crons = parseCrons(
    readFileSync(
      new URL('../../../../apps/stack/wrangler.toml', import.meta.url),
      'utf8'
    )
  );
  if (
    !sameCrons(
      crons,
      scheduledCrons(await options.call('GET', path + '/schedules'))
    )
  )
    throw new Error('Production schedules differ from the release');
}

function checkOpening() {
  const bytes = readFileSync(required('OPENING_FILE'));
  const digest = required('OPENING_SHA256');
  const status = openingStatus(bytes, digest);
  if (status === 'healthy') {
    if (sha256(bytes) === digest)
      appendFileSync(required('GITHUB_OUTPUT'), 'verified=true\n');
    return;
  }
  if (status === 'broken')
    appendFileSync(
      required('GITHUB_OUTPUT'),
      'unhealthy=true\nmissing=' + missingOpeningParts(bytes).join(',') + '\n'
    );
  throw new Error(
    'Invalid opening controls or application module (' + status + ')'
  );
}

function requireSmokeWorkflow() {
  const mode = process.argv[2];
  const workflow =
    mode === 'recover'
      ? 'repair-production'
      : mode === 'confirm' || mode === 'restored'
        ? 'verify-recovery'
        : 'verify-production-smoke';
  const repository = required('GITHUB_REPOSITORY');
  if (
    required('GITHUB_WORKFLOW_REF') !==
      `${repository}/.github/workflows/${workflow}.yml@refs/heads/main` ||
    required('GITHUB_EVENT_NAME') !== 'workflow_run' ||
    required('GITHUB_REF') !== 'refs/heads/main' ||
    required('GITHUB_ACTIONS') !== 'true'
  )
    throw new Error('Expected a production smoke run on main');
}

async function main(): Promise<void> {
  requireSmokeWorkflow();
  if (['opening', 'restored'].includes(process.argv[2] ?? ''))
    return checkOpening();
  const { workerName, healthUrls } = productTargets(
    readFileSync(
      new URL('../../infra-shared/tofu/envs/prd.tfvars.json', import.meta.url),
      'utf8'
    ),
    required('PRODUCT_IDENTITY_JSON')
  );
  const ports = {
    probe: healthy,
    sleep: (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms)),
  };
  if (process.argv[2] === 'confirm') return confirmRecovery(ports, healthUrls);
  const commit = required('RELEASE_COMMIT');
  const record = readFileSync(required('RELEASE_RECORD'));
  const { versionId, manifest, artifact } = verifiedUpload(
    record,
    sha256(record),
    commit
  );
  const options = {
    call: cloudflare(required('CLOUDFLARE_API_TOKEN')),
    accountId: required('CLOUDFLARE_ACCOUNT_ID'),
    commit,
    versionId,
    manifest,
    workerName,
    healthUrls,
    ports,
  };
  if (process.argv[2] === 'inspect') {
    return inspectRelease(options, artifact);
  }
  if (process.argv[2] !== 'recover')
    throw new Error('Expected inspect or recover');
  const outcome = await recover(options);
  writeLine(
    outcome.action === 'none'
      ? 'No rollback needed.'
      : `Rolled back from ${outcome.from ?? 'unknown'} to ${outcome.to}.`
  );
}
if (import.meta.main) await main();
