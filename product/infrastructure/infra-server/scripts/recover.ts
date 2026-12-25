// @io-wall-ok timers filesystem environment
import { appendFileSync, readFileSync } from 'node:fs';
import { canaryMessage, probeLabel } from '../src/canary.ts';
import {
  type Deployment,
  deploymentsOf,
  latestDeployment,
} from '../src/cloudflare-wire.ts';
import { COMMIT_SHA } from '../src/promotion.ts';
import { requireReleaseWorkflow } from '../src/release-context.ts';
import {
  candidateHealthUrls,
  type HealthPorts,
  PROMOTION_SMOKE_POLICY,
  RECOVERY_SMOKE_POLICY,
  smokeCheck,
} from '../src/release-health.ts';
import { verifiedUpload } from './promote.ts';
import {
  type CloudflareCall,
  cloudflare,
  healthy,
  productTargets,
  required,
  rollback,
} from './rollback.ts';
import { writeLine } from './stdout-line.ts';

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
  readonly previous: string;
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

function ownsInterruptedCanary(
  newest: Deployment | undefined,
  options: RecoveryOptions
): boolean {
  const message = newest?.annotations?.['workers/message'];
  return (
    newest?.versions.length === 2 &&
    newest.versions.some(
      (version) =>
        version.version_id === options.versionId &&
        message === canaryMessage(options.commit, version.percentage)
    )
  );
}

export async function recover(options: RecoveryOptions): Promise<Recovery> {
  if (!COMMIT_SHA.test(options.commit))
    throw new Error('Invalid recovery commit');
  const path = `/accounts/${options.accountId}/workers/scripts/${options.workerName}/deployments`;
  const history = deploymentsOf(await options.call('GET', path));
  const newest = latestDeployment(history);
  const interrupted = ownsInterruptedCanary(newest, options);
  if (!newest || (!interrupted && newest.versions.length !== 1))
    throw new Error(
      'Cannot establish production traffic from an empty history or an unattributed split. Refusing automatic rollback.'
    );
  if (!interrupted) {
    const owned = ownsFullDeployment(newest, options);
    const unhealthy = await smokeCheck(
      options.ports,
      owned ? candidateHealthUrls(options) : options.healthUrls,
      PROMOTION_SMOKE_POLICY
    );
    if (unhealthy.length === 0) return { action: 'none' };
    if (!owned)
      throw new Error(
        'Cannot attribute unhealthy production to this release. Refusing automatic rollback.'
      );
  }
  const result = await rollback({
    call: options.call,
    accountId: options.accountId,
    workerName: options.workerName,
    expectedDeployment: newest,
    versionId: options.previous,
  });
  const stillFailing = await smokeCheck(
    options.ports,
    options.healthUrls,
    RECOVERY_SMOKE_POLICY
  );
  if (stillFailing.length > 0) {
    throw new Error(
      `rolled back to ${result.to}, but ${stillFailing.map(probeLabel).join(', ')} does not answer ok`
    );
  }
  return { action: 'rolled-back', ...result };
}

async function main(): Promise<void> {
  requireReleaseWorkflow(process.env);
  const envFile = new URL(
    '../../infra-shared-ts/tofu/envs/prd.tfvars.json',
    import.meta.url
  );
  const { workerName, healthUrls } = productTargets(
    readFileSync(envFile, 'utf8'),
    required('PRODUCT_IDENTITY_JSON')
  );
  const mode = required('RELEASE_MODE');
  if (mode !== 'version')
    throw new Error('Recovery requires a verified version upload');
  const commit = required('GITHUB_SHA');
  const outcome = await recover({
    call: cloudflare(required('CLOUDFLARE_API_TOKEN')),
    accountId: required('CLOUDFLARE_ACCOUNT_ID'),
    commit,
    ...verifiedUpload(
      readFileSync(required('RELEASE_RECORD')),
      required('RELEASE_RECORD_SHA256'),
      commit
    ),
    workerName,
    healthUrls,
    ports: {
      probe: healthy,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    },
  });
  const line =
    outcome.action === 'none'
      ? `Production answers ok on ${workerName}; no rollback needed.`
      : `Recovered ${workerName}: rolled back from ${outcome.from ?? 'none'} to ${outcome.to}.`;
  writeLine(line);
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary) appendFileSync(summary, `### Release recovery\n\n${line}\n`);
}

if (import.meta.main) {
  await main();
}
