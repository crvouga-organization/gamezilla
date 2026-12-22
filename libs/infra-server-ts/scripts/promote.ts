// @io-wall-ok timers network filesystem environment clock
import { appendFileSync, readFileSync } from 'node:fs';
import {
  type CanaryPolicy,
  canaryMessage,
  canaryRollbackMessage,
  compareCanaryToBaseline,
  DEFAULT_CANARY_POLICY,
  measureWindow,
  probeLabel,
  requireCanaryTraffic,
  versionOverride,
} from '../src/canary.ts';
import {
  type Deployment,
  deploymentsOf,
  latestDeployment,
  requireSameDeployment,
  scheduledCrons,
  validateCandidate,
  verifiedUpload,
} from '../src/cloudflare-wire.ts';
import {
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
  canaryDeployments,
  candidateHealthUrls,
  confirmationDeployments,
  type HealthPorts,
  PROMOTION_SMOKE_POLICY,
  RECOVERY_SMOKE_POLICY,
  smokeCheck,
  trafficWindowMs,
} from '../src/release-health.ts';
import { fieldOf } from '../src/wire-shape.ts';
import {
  abandonedVersions,
  type CloudflareCall,
  cloudflare,
  healthy,
  productTargets,
  required,
  rollback,
} from './rollback.ts';
import { writeLine } from './stdout-line.ts';

const MESSAGE = 'workers/message';
export type PromotePorts = HealthPorts & {
  readonly call: CloudflareCall;
  readonly relation: (
    liveCommit: string,
    candidate: string
  ) => Promise<CommitRelation>;
  readonly log: (line: string) => void;
  readonly now?: () => number;
  readonly remainingMs?: () => number;
};

export type PromoteRequest = {
  readonly accountId: string;
  readonly workerName: string;
  readonly healthUrls: readonly string[];
  readonly versionId: string;
  readonly previous: string;
  readonly artifact: string;
  readonly manifest: string;
  readonly commit: string;
  readonly crons: readonly string[];
  readonly canary?: CanaryPolicy | false;
};

export type PromoteOutcome =
  | { readonly kind: 'promoted'; readonly from: string | undefined }
  | { readonly kind: 'skipped'; readonly reason: string };

export { verifiedUpload };

function deploymentsPath(request: PromoteRequest): string {
  return `/accounts/${request.accountId}/workers/scripts/${request.workerName}/deployments`;
}

type ReleaseSnapshot = LiveRelease & {
  readonly deployment: Deployment | undefined;
};

async function readLive(
  ports: PromotePorts,
  request: PromoteRequest,
  expected?: Deployment
): Promise<ReleaseSnapshot> {
  const history = await confirmationDeployments(
    () => ports.call('GET', deploymentsPath(request)),
    ports,
    expected
  );
  const latest = latestDeployment(history);
  if (latest && latest.versions.length !== 1)
    throw new Error('Production has an unresolved traffic split');
  const abandoned = abandonedVersions(history);
  if (
    abandoned.has(request.versionId) ||
    history.some((entry) =>
      entry.versions.some(
        ({ version_id, percentage }) =>
          abandoned.has(version_id) &&
          entry.annotations?.[MESSAGE] ===
            (percentage === 100
              ? request.commit
              : canaryMessage(request.commit, percentage))
      )
    )
  )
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
  request: PromoteRequest,
  expected: Deployment | undefined
): Promise<boolean> {
  const live = scheduledCrons(await ports.call('GET', schedulesPath(request)));
  requireSameDeployment((await readLive(ports, request)).deployment, expected);
  if (sameCrons(live, request.crons)) return false;
  await ports.call(
    'PUT',
    schedulesPath(request),
    request.crons.map((cron) => ({ cron }))
  );
  const confirmed = scheduledCrons(
    await ports.call('GET', schedulesPath(request))
  );
  if (!sameCrons(confirmed, request.crons))
    throw new Error('Cloudflare did not confirm the requested cron schedules');
  requireSameDeployment((await readLive(ports, request)).deployment, expected);
  ports.log(`Cron schedules now ${request.crons.join(', ') || 'none'}.`);
  return true;
}

class ReleaseDeadlineError extends Error {}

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
  }
): Promise<void> {
  const path = deploymentsPath(request);
  const history = deploymentsOf(
    await ports.call('GET', path).catch((cause: unknown) => {
      throw new Error('Unable to confirm traffic before switch', { cause });
    })
  );
  requireSameDeployment(latestDeployment(history), expected);
  if (ports.remainingMs) {
    const remaining = ports.remainingMs();
    const policy =
      target.versions.length === 2
        ? request.canary || DEFAULT_CANARY_POLICY
        : undefined;
    if (!Number.isFinite(remaining) || remaining < trafficWindowMs(policy))
      throw new ReleaseDeadlineError(
        'Insufficient release time for a verified traffic switch'
      );
  }
  await ports.call('POST', path, {
    strategy: 'percentage',
    versions: target.versions,
    annotations: { [MESSAGE]: target.message },
  });
}

async function rollBack(
  ports: PromotePorts,
  request: PromoteRequest,
  detail: {
    readonly expected: Deployment;
    readonly message?: string;
    readonly reason?: string;
  }
): Promise<never> {
  const { previous } = request;
  await rollback({
    call: ports.call,
    accountId: request.accountId,
    workerName: request.workerName,
    versionId: previous,
    expectedDeployment: detail.expected,
    message: detail.message ?? rollbackMessage(request.commit),
  });
  const failed = await smokeCheck(
    ports,
    request.healthUrls,
    RECOVERY_SMOKE_POLICY
  );
  const verdict =
    failed.length === 0
      ? 'recovery health checks passed'
      : `rollback did not restore health: ${failed.map(probeLabel).join(', ')}`;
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
      await canaryDeployments(ports, deploymentsPath(request), expected)
    ),
    request,
    previousVersionId,
    candidatePct
  );
  if (policy.settleMs > 0) await ports.sleep(policy.settleMs);
  const canary = await measureWindow(ports, candidateHealthUrls(request), {
    ...windowOptions,
    samples: policy.canarySamples,
    warmupSamples: policy.canaryWarmupSamples,
    headers: versionOverride(request.workerName, request.versionId),
  });
  const verdict = compareCanaryToBaseline(baseline, canary, policy);
  if (!verdict.ok) {
    return rollBack(ports, request, {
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
  expected: Deployment | undefined
): Promise<PromoteOutcome> {
  try {
    await switchToFullTraffic(ports, request, expected);
  } catch (error) {
    if (
      error instanceof ReleaseDeadlineError &&
      expected?.versions.length === 2
    )
      return rollBack(ports, request, {
        expected,
        message: canaryRollbackMessage(request.commit, 'deadline'),
        reason: error.message,
      });
    throw error;
  }
  const active = await readLive(ports, request, expected);
  await verifyFullTraffic(ports, request, active);
  return { kind: 'promoted', from: request.previous };
}

async function verifyFullTraffic(
  ports: PromotePorts,
  request: PromoteRequest,
  active: ReleaseSnapshot
): Promise<void> {
  if (
    !active.deployment ||
    active.versionId !== request.versionId ||
    active.deployment.annotations?.[MESSAGE] !== request.commit
  ) {
    throw new Error('Unable to verify full traffic for the candidate commit');
  }
  ports.log(
    `Version ${request.versionId} has 100% of traffic; smoke-checking.`
  );
  const failed = await smokeCheck(
    ports,
    candidateHealthUrls(request),
    PROMOTION_SMOKE_POLICY
  );
  if (failed.length)
    return rollBack(ports, request, {
      expected: active.deployment,
    });
  await syncSchedules(ports, request, active.deployment);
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
  validateCandidate(request, { version });
}

export async function promote(
  unguarded: PromotePorts,
  request: PromoteRequest
): Promise<PromoteOutcome> {
  validateCandidate(request);
  if (request.healthUrls.length === 0)
    throw new Error('No health probes configured');
  const ports = withReadRetries(unguarded);
  const live = await readLive(ports, request);
  if (live.versionId === request.versionId) {
    await verifyWorkerVersion(ports, request);
    await verifyFullTraffic(unguarded, request, live);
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
  if (!live.versionId || live.versionId !== request.previous)
    throw new Error(
      'Production no longer matches the verified rollback target'
    );
  await verifyWorkerVersion(ports, request);
  const expected = await maybeRunCanary(unguarded, request, live);
  return promoteToFull(unguarded, request, expected);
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
  return `Promoted ${request.commit} on ${workerName}: version ${request.versionId} (previous ${outcome.from ?? 'none'}), sha256:${request.artifact}.`;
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
    ...verifiedUpload(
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
  const deadline = Number(required('RELEASE_DEADLINE')) * 1000;
  const outcome = await promote(
    {
      call: cloudflare(required('CLOUDFLARE_API_TOKEN')),
      relation: githubRelation,
      probe: healthy,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      log: (line) => writeLine(line),
      now: () => Date.now(),
      remainingMs: () => deadline - Date.now(),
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
