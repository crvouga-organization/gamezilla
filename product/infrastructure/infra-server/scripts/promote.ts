// @io-wall-ok filesystem environment process
import { appendFileSync, readFileSync } from 'node:fs';
import {
  type Deployment,
  deploymentsOf,
  latestDeployment,
  releaseTarget,
  requireSameDeployment,
  scheduledCrons,
} from '../src/cloudflare-wire.ts';
import {
  COMMIT_SHA,
  type CommitRelation,
  decidePromotion,
  liveRelease,
  parseCrons,
  promotionMessage,
  sameCrons,
} from '../src/promotion.ts';
import { productionHasWaited } from '../src/promotion-wait.ts';
import {
  compareGithub,
  currentWebSource,
  githubRelation,
  requireReleaseWorkflow,
  withReadRetries,
} from '../src/release-context.ts';
import { webDeploySequence } from '../src/release-outputs.ts';
import { fieldOf } from '../src/wire-shape.ts';
import { releaseTime, writeLine } from './cli-runtime.ts';
import {
  abandonedVersions,
  type CloudflareCall,
  cloudflare,
  productTargets,
  required,
} from './rollback.ts';

export type PromotePorts = {
  readonly call: CloudflareCall;
  readonly relation: (
    liveCommit: string,
    candidate: string
  ) => Promise<CommitRelation>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly desired?: () => Promise<boolean>;
  readonly now?: () => number;
};

export type PromoteRequest = {
  readonly accountId: string;
  readonly workerName: string;
  readonly versionId: string;
  readonly commit: string;
  readonly crons: readonly string[];
  readonly artifact?: string;
};

export type PromoteOutcome =
  | { readonly kind: 'promoted'; readonly from: string | undefined }
  | { readonly kind: 'skipped'; readonly reason: string };

function requireValidTarget({ commit, versionId }: PromoteRequest): void {
  if (!COMMIT_SHA.test(commit)) throw new Error('Invalid commit SHA');
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(versionId))
    throw new Error('Invalid Worker version id');
}

async function switchTrafficOnce(
  call: CloudflareCall,
  path: string,
  { commit, versionId }: PromoteRequest
): Promise<void> {
  const message = promotionMessage(commit);
  try {
    await call('POST', path + '/deployments', {
      strategy: 'percentage',
      versions: [{ version_id: versionId, percentage: 100 }],
      annotations: { 'workers/message': message },
    });
  } catch (error) {
    const active = latestDeployment(
      deploymentsOf(await call('GET', path + '/deployments'))
    );
    if (
      active?.annotations?.['workers/message'] !== message ||
      active.versions.length !== 1 ||
      active.versions[0]?.version_id !== versionId
    )
      throw error;
  }
}

export async function refusedCandidate(
  history: readonly Deployment[],
  candidate: PromoteRequest,
  version: (id: string) => Promise<unknown>
) {
  const abandoned = abandonedVersions(history);
  if (abandoned.has(candidate.versionId)) return true;
  if (
    history.some((entry) =>
      entry.annotations?.['workers/message']?.startsWith(
        'rollback: ' + candidate.commit + ' failed '
      )
    )
  )
    return true;
  if (
    history.some(
      (entry) =>
        entry.annotations?.['workers/message'] === candidate.commit &&
        entry.versions.some((v) => abandoned.has(v.version_id))
    )
  )
    return true;
  const digest = candidate.artifact;
  if (!digest || !abandoned.size) return false;
  const versions = await Promise.all([...abandoned].map(version));
  return versions.some((remote) => {
    const message = fieldOf(fieldOf(remote, 'annotations'), 'workers/message');
    return (
      typeof message === 'string' &&
      (message.startsWith(candidate.commit + ' sha256:') ||
        message.endsWith(' sha256:' + digest))
    );
  });
}

function activeSource(history: readonly Deployment[]) {
  const current = latestDeployment(history);
  const live = liveRelease(history);
  if (!current || current.versions.length !== 1 || !live.commit)
    throw new Error('Cannot establish the live commit');
  return { current, live: { ...live, commit: live.commit } };
}

export async function reconcileSchedules(
  call: CloudflareCall,
  path: string,
  crons: readonly string[],
  expected?: Deployment
) {
  const endpoint = path + '/schedules';
  if (sameCrons(scheduledCrons(await call('GET', endpoint)), crons)) return;
  if (expected) {
    const history = deploymentsOf(await call('GET', path + '/deployments'));
    requireSameDeployment(latestDeployment(history), expected);
  }
  await call(
    'PUT',
    endpoint,
    crons.map((cron) => ({ cron }))
  );
}

export async function promote(
  transport: PromotePorts,
  request: PromoteRequest
): Promise<PromoteOutcome> {
  const { accountId, workerName, versionId, commit, crons } = request;
  requireValidTarget(request);
  const ports = withReadRetries(transport);
  const path = `/accounts/${accountId}/workers/scripts/${workerName}`;
  const deployments = async () =>
    deploymentsOf(await ports.call('GET', path + '/deployments'));
  const history = await deployments();
  const { current, live } = activeSource(history);
  if (
    await refusedCandidate(history, request, (id) =>
      ports.call('GET', path + '/versions/' + id)
    )
  )
    return { kind: 'skipped', reason: 'previously rolled back' };
  const same = live.versionId === versionId;
  if (!same) {
    const decision = decidePromotion(
      live.commit,
      await ports.relation(live.commit, commit)
    );
    if (decision.kind === 'refuse') throw new Error(decision.reason);
    if (decision.kind === 'skip')
      return { kind: 'skipped', reason: decision.reason };
    if (
      transport.desired &&
      !productionHasWaited(history, (transport.now ?? releaseTime.now)()) &&
      !(await transport.desired())
    )
      return { kind: 'skipped', reason: 'superseded' };
    requireSameDeployment(latestDeployment(await deployments()), current);
    await switchTrafficOnce(ports.call, path, request);
  }
  await reconcileSchedules(ports.call, path, crons);
  return same
    ? { kind: 'skipped', reason: 'already live' }
    : { kind: 'promoted', from: live.versionId };
}

function readRequest(): PromoteRequest {
  const envFile = new URL(
    '../../infra-shared/tofu/envs/prd.tfvars.json',
    import.meta.url
  );
  const { workerName } = productTargets(
    readFileSync(envFile, 'utf8'),
    required('PRODUCT_IDENTITY_JSON')
  );
  const { versionId, artifact } = releaseTarget(
    readFileSync(required('RELEASE_RECORD')),
    required('RELEASE_RECORD_SHA256'),
    required('GITHUB_SHA')
  );
  return {
    accountId: required('CLOUDFLARE_ACCOUNT_ID'),
    workerName,
    versionId,
    artifact,
    commit: required('GITHUB_SHA'),
    crons: parseCrons(
      readFileSync(
        new URL('../../../../apps/stack/wrangler.toml', import.meta.url),
        'utf8'
      )
    ),
  };
}

async function main(): Promise<void> {
  requireReleaseWorkflow(process.env);
  const select = process.argv[2] === 'select';
  if (
    !select &&
    required('RELEASE_SEQUENCE') !==
      String(webDeploySequence(required('GITHUB_RUN_NUMBER')))
  )
    throw new Error('Production data was not published by this deployment');
  const request = readRequest();
  const { workerName } = request;
  const call = cloudflare(required('CLOUDFLARE_API_TOKEN'));
  const desired = async () =>
    currentWebSource(
      await compareGithub(
        required('GITHUB_REPOSITORY'),
        required('GITHUB_TOKEN'),
        request.commit,
        'main'
      )
    );
  if (select) {
    const path =
      '/accounts/' + request.accountId + '/workers/scripts/' + workerName;
    const history = deploymentsOf(await call('GET', path + '/deployments'));
    const publish =
      activeSource(history).live.commit !== request.commit &&
      (productionHasWaited(history, releaseTime.now()) || (await desired())) &&
      !(await refusedCandidate(history, request, (id) =>
        call('GET', path + '/versions/' + id)
      ));
    appendFileSync(
      required('GITHUB_OUTPUT'),
      'publish=' + String(publish) + '\n'
    );
    return;
  }
  const outcome = await promote(
    {
      call,
      desired,
      relation: githubRelation(
        required('GITHUB_REPOSITORY'),
        required('GITHUB_TOKEN')
      ),
      sleep: releaseTime.sleep,
    },
    request
  );
  const line =
    outcome.kind === 'promoted'
      ? `Promoted ${request.commit} on ${workerName}: version ${request.versionId}.`
      : `Skipped ${request.commit}: ${outcome.reason}.`;
  writeLine(line);
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary) appendFileSync(summary, `### Release promotion\n\n${line}\n`);
}

if (import.meta.main) {
  await main();
}
