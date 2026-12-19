// @io-wall-ok timers network filesystem environment clock
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import {
  type CanaryPolicy,
  canaryMessage,
  canaryRollbackMessage,
  compareCanaryToBaseline,
  DEFAULT_CANARY_POLICY,
  measureWindow,
  requireCanaryTraffic,
  versionOverride,
} from '../src/canary.ts';
import {
  type Deployment,
  deploymentsOf,
  latestDeployment,
  requireSameDeployment,
  scheduledCrons,
} from '../src/cloudflare-wire.ts';
import {
  COMMIT_SHA,
  type CommitRelation,
  decidePromotion,
  type LiveRelease,
  liveRelease,
  parseCrons,
  parseRelation,
  promotionMessage,
  retryRead,
  rollbackMessage,
  sameCrons,
} from '../src/promotion.ts';
import { requireReleaseWorkflow } from '../src/release-context.ts';
import {
  type HealthPorts,
  PROMOTION_SMOKE_POLICY,
  RECOVERY_SMOKE_POLICY,
  smokeCheck,
} from '../src/release-health.ts';
import { fieldOf } from '../src/wire-shape.ts';
import {
  abandonedVersions,
  type CloudflareCall,
  cloudflare,
  healthy,
  productTargets,
  required,
  verifyRollbackTraffic,
} from './rollback.ts';
import { writeLine } from './stdout-line.ts';

const MESSAGE = 'workers/message';
const VERSION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type PromotePorts = HealthPorts & {
  readonly call: CloudflareCall;
  readonly relation: (
    liveCommit: string,
    candidate: string
  ) => Promise<CommitRelation>;
  readonly log: (line: string) => void;
  readonly now?: () => number;
};

export type PromoteRequest = {
  readonly accountId: string;
  readonly workerName: string;
  readonly healthUrls: readonly string[];
  readonly versionId: string;
  readonly commit: string;
  readonly crons: readonly string[];
  readonly canary?: CanaryPolicy | false;
};

export type PromoteOutcome =
  | { readonly kind: 'promoted'; readonly from: string | undefined }
  | { readonly kind: 'skipped'; readonly reason: string };

export function verifiedUpload(
  record: Uint8Array,
  digest: string,
  commit: string
): string {
  if (createHash('sha256').update(record).digest('hex') !== digest) {
    throw new Error('Release upload record digest mismatch');
  }
  const data: unknown = JSON.parse(new TextDecoder().decode(record));
  const upload = fieldOf(data, 'upload');
  const version = fieldOf(upload, 'versionId');
  if (
    !COMMIT_SHA.test(commit) ||
    fieldOf(data, 'message') !== commit ||
    fieldOf(upload, 'mode') !== 'version' ||
    typeof version !== 'string' ||
    !VERSION_ID.test(version)
  ) {
    throw new Error(
      'Upload record does not identify a Worker version built for this commit'
    );
  }
  return version;
}

function deploymentsPath(request: PromoteRequest): string {
  return `/accounts/${request.accountId}/workers/scripts/${request.workerName}/deployments`;
}

type ReleaseSnapshot = LiveRelease & {
  readonly deployment: Deployment | undefined;
};

async function readLive(
  ports: PromotePorts,
  request: PromoteRequest
): Promise<ReleaseSnapshot> {
  const history = deploymentsOf(
    await ports.call('GET', deploymentsPath(request))
  );
  const latest = latestDeployment(history);
  if (latest && latest.versions.length !== 1)
    throw new Error('Production has an unresolved traffic split');
  if (abandonedVersions(history).has(request.versionId))
    throw new Error('Worker version was previously rolled back');
  const live = liveRelease(history);
  if (live.versionId && !live.commit)
    throw new Error('Cannot establish the live commit');
  return { ...live, deployment: latest };
}

function schedulesPath(request: PromoteRequest): string {
  return `/accounts/${request.accountId}/workers/scripts/${request.workerName}/schedules`;
}

export async function syncSchedules(
  ports: PromotePorts,
  request: PromoteRequest
): Promise<boolean> {
  const live = scheduledCrons(await ports.call('GET', schedulesPath(request)));
  if (sameCrons(live, request.crons)) return false;
  await ports.call(
    'PUT',
    schedulesPath(request),
    request.crons.map((cron) => ({ cron }))
  );
  ports.log(`Cron schedules now ${request.crons.join(', ') || 'none'}.`);
  return true;
}

type TrafficAllocation = {
  readonly version_id: string;
  readonly percentage: number;
};

async function switchTraffic(
  ports: PromotePorts,
  request: PromoteRequest,
  expected: Deployment | undefined,
  target: {
    readonly versions: readonly TrafficAllocation[];
    readonly message: string;
    readonly force?: boolean;
  }
): Promise<void> {
  const path = `${deploymentsPath(request)}${target.force ? '?force=true' : ''}`;
  const history = deploymentsOf(
    await ports
      .call('GET', deploymentsPath(request))
      .catch((cause: unknown) => {
        throw new Error('Unable to confirm traffic before switch', { cause });
      })
  );
  requireSameDeployment(latestDeployment(history), expected);
  await ports.call('POST', path, {
    strategy: 'percentage',
    versions: target.versions,
    annotations: { [MESSAGE]: target.message },
  });
}

async function rollBack(
  ports: PromotePorts,
  request: PromoteRequest,
  previous: string,
  detail: {
    readonly expected: Deployment;
    readonly message?: string;
    readonly reason?: string;
  }
): Promise<never> {
  await switchTraffic(ports, request, detail.expected, {
    versions: [{ version_id: previous, percentage: 100 }],
    message: detail.message ?? rollbackMessage(request.commit),
    force: true,
  });
  await verifyRollbackTraffic(ports.call, deploymentsPath(request), previous);
  const failed = await smokeCheck(
    ports,
    request.healthUrls,
    RECOVERY_SMOKE_POLICY
  );
  const verdict =
    failed.length === 0
      ? 'recovery health checks passed'
      : `rollback did not restore health: ${failed.join(', ')}`;
  const cause = detail.reason ?? 'failed its smoke check';
  throw new Error(
    `version ${request.versionId} ${cause}; rolled back to ${previous}; ${verdict}`
  );
}

async function runCanaryStage(
  ports: PromotePorts,
  request: PromoteRequest,
  previous: { readonly versionId: string; readonly deployment: Deployment },
  policy: CanaryPolicy
): Promise<Deployment> {
  const { versionId: previousVersionId, deployment: expected } = previous;
  const windowOptions = {
    intervalMs: policy.sampleIntervalMs,
    probeTimeoutMs: policy.probeTimeoutMs,
  };
  const baseline = await measureWindow(ports, request.healthUrls, {
    ...windowOptions,
    samples: policy.baselineSamples,
  });
  if (baseline.failures > 0 || baseline.total === 0) {
    throw new Error('Cannot expose a canary without a healthy baseline');
  }
  const candidatePct = Math.max(
    1,
    Math.min(99, Math.round(policy.canaryPercentage))
  );
  await switchTraffic(ports, request, expected, {
    versions: [
      { version_id: previousVersionId, percentage: 100 - candidatePct },
      { version_id: request.versionId, percentage: candidatePct },
    ],
    message: canaryMessage(request.commit, candidatePct),
  });
  ports.log(
    `Version ${request.versionId} serving ${String(candidatePct)}% canary traffic; measuring health.`
  );

  const split = requireCanaryTraffic(
    latestDeployment(
      deploymentsOf(await ports.call('GET', deploymentsPath(request)))
    ),
    request,
    previousVersionId,
    candidatePct
  );
  if (policy.settleMs > 0) await ports.sleep(policy.settleMs);
  const canary = await measureWindow(ports, request.healthUrls, {
    ...windowOptions,
    samples: policy.canarySamples,
    headers: versionOverride(request.workerName, request.versionId),
  });
  const verdict = compareCanaryToBaseline(baseline, canary, policy);
  if (!verdict.ok) {
    return rollBack(ports, request, previousVersionId, {
      expected: split,
      message: canaryRollbackMessage(request.commit, verdict.reason),
      reason: `failed canary (${verdict.reason})`,
    });
  }
  ports.log(verdict.summary);
  return split;
}

async function switchToFullTraffic(
  ports: PromotePorts,
  request: PromoteRequest,
  expected: Deployment | undefined
): Promise<void> {
  const message = promotionMessage(request.commit);
  try {
    await switchTraffic(ports, request, expected, {
      versions: [{ version_id: request.versionId, percentage: 100 }],
      message,
    });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'TimeoutError')) {
      throw error;
    }
    const deployments = deploymentsOf(
      await ports.call('GET', deploymentsPath(request))
    );
    const latest = latestDeployment(deployments);
    if (
      latest?.annotations?.[MESSAGE] !== message ||
      latest.versions.length !== 1 ||
      latest.versions[0]?.version_id !== request.versionId ||
      latest.versions[0]?.percentage !== 100
    ) {
      throw error;
    }
  }
}

async function maybeRunCanary(
  ports: PromotePorts,
  request: PromoteRequest,
  live: ReleaseSnapshot
): Promise<Deployment | undefined> {
  const { versionId, deployment } = live;
  if (versionId === undefined || !deployment || request.canary === false) {
    return deployment;
  }
  return runCanaryStage(
    ports,
    request,
    { versionId, deployment },
    request.canary ?? DEFAULT_CANARY_POLICY
  );
}

async function promoteToFull(
  ports: PromotePorts,
  request: PromoteRequest,
  previousVersionId: string | undefined,
  expected: Deployment | undefined
): Promise<PromoteOutcome> {
  await switchToFullTraffic(ports, request, expected);
  const active = await readLive(ports, request);
  if (
    !active.deployment ||
    active.versionId !== request.versionId ||
    active.deployment.annotations?.[MESSAGE] !== request.commit
  ) {
    throw new Error('Unable to verify full traffic for the candidate');
  }
  ports.log(
    `Version ${request.versionId} has 100% of traffic; smoke-checking.`
  );
  const failed = await smokeCheck(
    ports,
    request.healthUrls,
    PROMOTION_SMOKE_POLICY
  );
  if (failed.length === 0) {
    const live = await readLive(ports, request);
    requireSameDeployment(live.deployment, active.deployment);
    await syncSchedules(ports, request);
    return { kind: 'promoted', from: previousVersionId };
  }
  if (previousVersionId === undefined) {
    throw new Error(
      `${failed.join(', ')} did not answer ok, and there is no earlier version to roll back to`
    );
  }
  return rollBack(ports, request, previousVersionId, {
    expected: active.deployment,
  });
}

function validate(request: PromoteRequest): void {
  if (request.healthUrls.length === 0)
    throw new Error('No health probes configured');
  if (!VERSION_ID.test(request.versionId)) {
    throw new Error(`'${request.versionId}' is not a Worker version id`);
  }
  if (!COMMIT_SHA.test(request.commit)) {
    throw new Error(`'${request.commit}' is not a commit SHA`);
  }
}

function withReadRetries(ports: PromotePorts): PromotePorts {
  return {
    ...ports,
    call: (method, path, body) =>
      method === 'GET'
        ? retryRead(() => ports.call(method, path, body), ports.sleep)
        : ports.call(method, path, body),
    relation: (liveCommit, candidate) =>
      retryRead(() => ports.relation(liveCommit, candidate), ports.sleep),
  };
}

async function verifyWorkerVersion(
  ports: PromotePorts,
  request: PromoteRequest
): Promise<void> {
  const version = await ports.call(
    'GET',
    `/accounts/${request.accountId}/workers/scripts/${request.workerName}/versions/${request.versionId}`
  );
  if (
    fieldOf(version, 'id') !== request.versionId ||
    fieldOf(fieldOf(version, 'annotations'), MESSAGE) !== request.commit
  ) {
    throw new Error(
      'Cloudflare Worker version does not match the candidate commit'
    );
  }
}

export async function promote(
  unguarded: PromotePorts,
  request: PromoteRequest
): Promise<PromoteOutcome> {
  validate(request);
  const ports = withReadRetries(unguarded);
  const live = await readLive(ports, request);
  if (live.versionId === request.versionId) {
    if (live.commit !== request.commit)
      throw new Error(
        'Live Worker version does not match the candidate commit'
      );
    await syncSchedules(ports, request);
    return { kind: 'skipped', reason: 'already live' };
  }
  const relation =
    live.commit === undefined
      ? undefined
      : await ports.relation(live.commit, request.commit);
  const decision = decidePromotion(live.commit, relation);
  if (decision.kind === 'refuse') throw new Error(decision.reason);
  if (decision.kind === 'skip') {
    return { kind: 'skipped', reason: decision.reason };
  }
  await verifyWorkerVersion(ports, request);
  const expected = await maybeRunCanary(ports, request, live);
  return promoteToFull(ports, request, live.versionId, expected);
}

async function githubRelation(
  liveCommit: string,
  candidate: string
): Promise<CommitRelation> {
  const repository = required('GITHUB_REPOSITORY');
  const response = await fetch(
    `https://api.github.com/repos/${repository}/compare/${liveCommit}...${candidate}`,
    {
      headers: {
        authorization: `Bearer ${required('GITHUB_TOKEN')}`,
        accept: 'application/vnd.github+json',
      },
      signal: AbortSignal.timeout(5_000),
    }
  );
  if (!response.ok) {
    throw new Error(`GitHub compare answered ${String(response.status)}`);
  }
  const body: unknown = await response.json();
  return parseRelation(fieldOf(body, 'status'));
}

function summarize(
  workerName: string,
  request: PromoteRequest,
  outcome: PromoteOutcome
): string {
  if (outcome.kind === 'skipped') {
    return `Promotion of ${request.commit} skipped on ${workerName}: ${outcome.reason}; production keeps the newer or same release.`;
  }
  return `Promoted ${request.commit} on ${workerName}: version ${request.versionId} (previous ${outcome.from ?? 'none'}).`;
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
  const request: PromoteRequest = {
    accountId: required('CLOUDFLARE_ACCOUNT_ID'),
    workerName,
    healthUrls,
    versionId: verifiedUpload(
      readFileSync(required('RELEASE_RECORD')),
      required('RELEASE_RECORD_SHA256'),
      required('GITHUB_SHA')
    ),
    commit: required('GITHUB_SHA'),
    crons: parseCrons(
      readFileSync(
        new URL('../../../apps/product-ts/wrangler.toml', import.meta.url),
        'utf8'
      )
    ),
  };
  const outcome = await promote(
    {
      call: cloudflare(required('CLOUDFLARE_API_TOKEN')),
      relation: githubRelation,
      probe: healthy,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      log: (line) => writeLine(line),
      now: () => Date.now(),
    },
    request
  );
  const line = summarize(workerName, request, outcome);
  writeLine(line);
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary) appendFileSync(summary, `### Release promotion\n\n${line}\n`);
}

if (import.meta.main) {
  await main();
}
