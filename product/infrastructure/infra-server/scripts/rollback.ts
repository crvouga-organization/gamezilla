// @io-wall-ok timers network filesystem process environment clock

import { appendFileSync, readFileSync } from 'node:fs';
import {
  canaryMessage,
  isReadinessBodyForProduction,
  probeLabel,
} from '../src/canary.ts';
import {
  type Deployment,
  deploymentsOf,
  latestDeployment,
  requireSameDeployment,
} from '../src/cloudflare-wire.ts';
import { isRollbackMessage } from '../src/promotion.ts';
import { requireReleaseWorkflow } from '../src/release-context.ts';
import {
  checkManifestResponse,
  createProbeContext,
  MANIFEST_PATH,
  type ManifestProbeVerdict,
  nextProbeAttemptState,
  type ProbeAttemptState,
  type ProbeContext,
  type ProbeHeaders,
  productTargets,
  RECOVERY_SMOKE_POLICY,
  ROLLBACK_CONFIRMATION_DELAY_MS,
  ROLLBACK_READ_TIMEOUT_MS,
  ROLLBACK_SWITCH_TIMEOUT_MS,
  smokeCheck,
} from '../src/release-health.ts';
import { fieldOf } from '../src/wire-shape.ts';
import { writeLine } from './stdout-line.ts';

const API = 'https://api.cloudflare.com/client/v4';
const VERSION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MESSAGE = 'workers/message';

export type CloudflareCall = (
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  body?: unknown
) => Promise<unknown>;

export function liveVersion(deployment: Deployment): string | undefined {
  return [...deployment.versions].sort((a, b) => b.percentage - a.percentage)[0]
    ?.version_id;
}

export function isRollback(deployment: Deployment): boolean {
  return isRollbackMessage(deployment.annotations?.[MESSAGE]);
}

function declaredFailures(
  history: readonly Deployment[],
  message: string
): readonly string[] {
  const from = /^rollback from (\S+) to \S+$/.exec(message)?.[1];
  if (from && VERSION_ID.test(from)) return [from];
  const commit = /^rollback: ([0-9a-f]{40}) failed /.exec(message)?.[1];
  if (!commit) return [];
  return history.flatMap((deployment) =>
    deployment.versions
      .filter(
        ({ percentage }) =>
          deployment.annotations?.[MESSAGE] ===
          (percentage === 100 ? commit : canaryMessage(commit, percentage))
      )
      .map(({ version_id }) => version_id)
  );
}

export function abandonedVersions(
  deployments: readonly Deployment[]
): ReadonlySet<string> {
  const ordered = [...deployments].sort(
    (a, b) => Date.parse(a.created_on) - Date.parse(b.created_on)
  );
  const abandoned = new Set<string>();
  for (const [index, deployment] of ordered.entries()) {
    if (!isRollback(deployment)) continue;
    const target = liveVersion(deployment);
    const failed = declaredFailures(
      ordered.slice(0, index),
      deployment.annotations?.[MESSAGE] ?? ''
    );
    for (const id of failed) if (id !== target) abandoned.add(id);
    for (const entry of ordered[index - 1]?.versions ?? []) {
      if (entry.version_id !== target) abandoned.add(entry.version_id);
    }
  }
  return abandoned;
}

function eligibleTargets(
  deployments: readonly Deployment[]
): readonly string[] {
  const newest = latestDeployment(deployments);
  const abandoned = abandonedVersions(deployments);
  const full = deployments
    .filter(
      (entry) =>
        entry.versions.length === 1 && entry.versions[0]?.percentage === 100
    )
    .sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on));
  const candidates = full
    .flatMap((entry) => entry.versions.map((version) => version.version_id))
    .filter((id) => !abandoned.has(id));
  if (!newest) return [];
  if (newest.versions.length === 1)
    return candidates.filter((id) => id !== liveVersion(newest));
  const prior = full[0]?.versions[0]?.version_id;
  return prior &&
    candidates.includes(prior) &&
    newest.versions.some((v) => v.version_id === prior)
    ? [prior]
    : [];
}

export function rollbackTarget(
  deployments: readonly Deployment[]
): string | undefined {
  return eligibleTargets(deployments)[0];
}

export type RollbackResult = {
  readonly from: string | undefined;
  readonly to: string;
};

type RollbackConfirmation = {
  readonly before: Deployment;
  readonly message: string;
  readonly acknowledged?: boolean;
};

async function confirmationHistory(
  call: CloudflareCall,
  path: string,
  expected?: RollbackConfirmation
) {
  const history = deploymentsOf(await call('GET', path));
  const latest = latestDeployment(history);
  if (
    !expected?.acknowledged ||
    latest?.created_on !== expected.before.created_on
  )
    return history;
  requireSameDeployment(latest, expected.before);
  await new Promise((resolve) =>
    setTimeout(resolve, ROLLBACK_CONFIRMATION_DELAY_MS)
  );
  return deploymentsOf(await call('GET', path));
}

export async function verifyRollbackTraffic(
  call: CloudflareCall,
  path: string,
  versionId: string,
  expected?: RollbackConfirmation
): Promise<void> {
  const history = await confirmationHistory(call, path, expected);
  const latest = latestDeployment(history);
  if (
    !latest ||
    latest.versions.length !== 1 ||
    latest.versions[0]?.version_id !== versionId ||
    latest.versions[0]?.percentage !== 100 ||
    (expected && latest.annotations?.[MESSAGE] !== expected.message) ||
    !isRollback(latest)
  ) {
    throw new Error('Rollback traffic could not be confirmed');
  }
  if (expected)
    requireSameDeployment(
      latestDeployment(history.filter((entry) => entry !== latest)),
      expected.before
    );
}

async function submitRollback(
  call: CloudflareCall,
  path: string,
  target: {
    readonly before: Deployment;
    readonly to: string;
    readonly message: string;
  }
): Promise<void> {
  if (!isRollbackMessage(target.message))
    throw new Error('Invalid rollback annotation');
  let submissionFailure: unknown;
  let acknowledged = false;
  try {
    await call('POST', `${path}?force=true`, {
      strategy: 'percentage',
      versions: [{ version_id: target.to, percentage: 100 }],
      annotations: { [MESSAGE]: target.message },
    });
    acknowledged = true;
  } catch (error) {
    submissionFailure = error;
  }
  try {
    await verifyRollbackTraffic(call, path, target.to, {
      ...target,
      acknowledged,
    });
  } catch (error) {
    if (!submissionFailure) throw error;
    throw new AggregateError(
      [submissionFailure, error],
      `Rollback traffic could not be confirmed after a failed submission: ${String(error)}`
    );
  }
}

function rollbackSource(newest: Deployment, to: string): string | undefined {
  return newest.versions.length === 1
    ? liveVersion(newest)
    : newest.versions.find((version) => version.version_id !== to)?.version_id;
}

function requireEligibleTarget(
  workerName: string,
  targets: readonly string[],
  { from, to }: RollbackResult
): void {
  if (!VERSION_ID.test(to)) {
    throw new Error(`'${to}' is not a Worker version id`);
  }
  if (to === from) {
    throw new Error(`${to} is already live on ${workerName}`);
  }
  if (!targets.includes(to))
    throw new Error(
      'Rollback target was never fully deployed, was abandoned, or is unsafe for the current split'
    );
}

function requireRollbackIntent(
  versionId: string | undefined,
  runAttempt: string | undefined
): void {
  if (!versionId && runAttempt !== undefined && runAttempt !== '1')
    throw new Error(
      'A rollback rerun requires an explicit Worker version. Inspect production and dispatch a new rollback.'
    );
}

export async function rollback(options: {
  readonly call: CloudflareCall;
  readonly accountId: string;
  readonly workerName: string;
  readonly versionId?: string;
  readonly runAttempt?: string;
  readonly expectedDeployment?: Deployment;
  readonly message?: string;
}): Promise<RollbackResult> {
  requireRollbackIntent(options.versionId, options.runAttempt);
  const path = `/accounts/${options.accountId}/workers/scripts/${options.workerName}/deployments`;
  const deployments = deploymentsOf(await options.call('GET', path));
  const newest = latestDeployment(deployments);
  if (options.expectedDeployment)
    requireSameDeployment(newest, options.expectedDeployment);
  const targets = eligibleTargets(deployments);
  if (options.expectedDeployment && options.versionId !== targets[0])
    throw new Error(
      'Recovery history differs from the verified rollback target'
    );
  const to = options.versionId || targets[0];
  if (to === undefined || !newest) {
    throw new Error(
      `${options.workerName} has no earlier healthy version to roll back to`
    );
  }
  const from = rollbackSource(newest, to);
  requireEligibleTarget(options.workerName, targets, { from, to });
  await submitRollback(options.call, path, {
    before: newest,
    to,
    message: options.message ?? `rollback from ${from ?? 'none'} to ${to}`,
  });
  return { from, to };
}

export { productTargets };

export function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function cloudflare(
  token: string,
  send: ProbeIo['send'] = (url, init) => fetch(url, init)
): CloudflareCall {
  return async (method, path, body) => {
    const timeout =
      method === 'GET' ? ROLLBACK_READ_TIMEOUT_MS : ROLLBACK_SWITCH_TIMEOUT_MS;
    const response = await send(`${API}${path}`, {
      method,
      redirect: 'error',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeout),
    }).catch(() => {
      throw new Error(`Cloudflare ${method} transport failed`);
    });
    const json: unknown = await response.json().catch(() => ({}));
    const errors = fieldOf(json, 'errors');
    if (
      !response.ok ||
      fieldOf(json, 'success') !== true ||
      (errors !== undefined && (!Array.isArray(errors) || errors.length > 0))
    ) {
      throw new Error(
        `Cloudflare ${method} answered ${String(response.status)}`
      );
    }
    return fieldOf(json, 'result');
  };
}

const READY_PATH = '/api/health/ready';

export type ProbeIo = {
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly send?: (url: string, init: RequestInit) => Promise<Response>;
  readonly report?: (line: string) => void;
  readonly confirmations?: number;
};

const defaultSend = (url: string, init: RequestInit): Promise<Response> =>
  fetch(url, init);

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const PROBE_IO: ProbeIo = {
  send: defaultSend,
  report: writeLine,
};

function httpFailure(url: string, status: number): string {
  return `Probe ${probeLabel(url)} answered ${String(status)}: {"status":"fail"}`;
}

async function checkReadinessResponse(
  response: Response,
  timing: {
    readonly pathname: string;
    readonly startedAtMs: number;
    readonly finishedAtMs: number;
    readonly timeoutMs: number;
  },
  report: (line: string) => void
): Promise<boolean> {
  const body: unknown = await response.json();
  if (
    timing.pathname === READY_PATH &&
    isReadinessBodyForProduction(body, response.headers, timing)
  )
    return true;
  report('Probe failed (readiness, status 200)');
  return false;
}

const resolveProbeIo = (io: ProbeIo): Required<ProbeIo> => ({
  send: io.send ?? defaultSend,
  report: io.report ?? writeLine,
  now: io.now ?? Date.now,
  sleep: io.sleep ?? defaultSleep,
  confirmations: io.confirmations ?? 1,
});

async function runProbeAttempt(
  ctx: ProbeContext,
  state: ProbeAttemptState,
  io: Required<ProbeIo>,
  onStatus: (status: number) => void
): Promise<ManifestProbeVerdict> {
  const startedAtMs = io.now();
  const remainingMs =
    state.attempt === 0 ? ctx.timeoutMs : ctx.deadlineMs - startedAtMs;
  if (
    state.attempt > 0 &&
    (!Number.isFinite(remainingMs) || remainingMs <= 0)
  ) {
    io.report('Probe failed (transport, status 0)');
    return 'fail';
  }
  onStatus(0);
  const response = await io.send(ctx.url, {
    headers: ctx.retryable
      ? { ...ctx.headers, connection: 'close' }
      : ctx.headers,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(remainingMs),
  });
  onStatus(response.status);
  if (response.status !== 200) {
    io.report(httpFailure(ctx.url, response.status));
    return 'fail';
  }
  if (ctx.pathname === MANIFEST_PATH) {
    return checkManifestResponse(
      response,
      {
        staleAttempt: state.staleAttempt,
        matches: state.matches,
        confirmations: ctx.confirmations,
        expected: ctx.expected,
        retryable: ctx.retryable,
        remainingMs: () => ctx.deadlineMs - io.now(),
      },
      io.report
    );
  }
  const ok = await checkReadinessResponse(
    response,
    {
      pathname: ctx.pathname,
      startedAtMs,
      finishedAtMs: io.now(),
      timeoutMs: ctx.timeoutMs,
    },
    io.report
  );
  return ok ? 'pass' : 'fail';
}

export async function healthy(
  url: string,
  timeoutMs: number,
  headers: ProbeHeaders = {},
  io: ProbeIo = PROBE_IO
): Promise<boolean> {
  const resolved = resolveProbeIo(io);
  let status = 0;
  try {
    const ctx = createProbeContext(url, timeoutMs, headers, {
      nowMs: resolved.now(),
      confirmations: resolved.confirmations,
    });
    let progress = { staleAttempt: 0, matches: 0 };
    for (let attempt = 0; attempt < ctx.maxAttempts; attempt += 1) {
      const state = { attempt, ...progress };
      const verdict = await runProbeAttempt(ctx, state, resolved, (next) => {
        status = next;
      });
      if (verdict === 'pass') return true;
      if (verdict === 'fail') return false;
      progress = nextProbeAttemptState(state, verdict);
      await resolved.sleep(verdict.delayMs);
    }
    return false;
  } catch {
    resolved.report(
      status === 0
        ? 'Probe failed (transport, status 0)'
        : 'Probe failed (response, status 200)'
    );
    return false;
  }
}

async function main(): Promise<void> {
  requireReleaseWorkflow(process.env);
  const envFile = new URL(
    '../../infra-shared/tofu/envs/prd.tfvars.json',
    import.meta.url
  );
  const { workerName, healthUrls } = productTargets(
    readFileSync(envFile, 'utf8'),
    required('PRODUCT_IDENTITY_JSON')
  );
  const requested = (process.argv[2] ?? process.env['VERSION_ID'] ?? '').trim();
  const result = await rollback({
    call: cloudflare(required('CLOUDFLARE_API_TOKEN')),
    accountId: required('CLOUDFLARE_ACCOUNT_ID'),
    workerName,
    runAttempt: required('GITHUB_RUN_ATTEMPT'),
    ...(requested ? { versionId: requested } : {}),
  });
  const lines = [
    `### Rolled back ${workerName}`,
    '',
    `- From: \`${result.from ?? 'none'}\``,
    `- To: \`${result.to}\``,
  ];
  writeLine(lines.join('\n'));
  const failed = await smokeCheck(
    {
      probe: healthy,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    },
    healthUrls,
    RECOVERY_SMOKE_POLICY
  );
  for (const url of healthUrls) {
    lines.push(
      `- ${probeLabel(url)}: ${failed.includes(url) ? 'NOT ok' : 'ok'}`
    );
  }
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary) appendFileSync(summary, `${lines.join('\n')}\n`);
  if (failed.length > 0) {
    throw new Error(
      `rolled back to ${result.to}, but ${failed.map(probeLabel).join(', ')} does not answer ok`
    );
  }
}

if (import.meta.main) {
  await main();
}
