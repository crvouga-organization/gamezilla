import { isDigest, sha256 } from './cloudflare-wire.ts';
import { COMMIT_SHA } from './promotion.ts';
import { list, literal, parseShape, shape, text } from './wire-shape.ts';

const SMOKE_INTERVAL_MS = 8000;
const SMOKE_PROBE_TIMEOUT_MS = 5000;

export type SmokePolicy = {
  readonly attempts: number;
  readonly intervalMs: number;
  readonly probeTimeoutMs: number;
};

export const DEFAULT_SMOKE_POLICY: SmokePolicy = {
  attempts: 6,
  intervalMs: SMOKE_INTERVAL_MS,
  probeTimeoutMs: SMOKE_PROBE_TIMEOUT_MS,
};

export const PROMOTION_SMOKE_POLICY: SmokePolicy = {
  attempts: 5,
  intervalMs: 4000,
  probeTimeoutMs: 5000,
};

export const RECOVERY_SMOKE_POLICY: SmokePolicy = {
  attempts: 2,
  intervalMs: 2000,
  probeTimeoutMs: 4000,
};

export const ROLLBACK_CONFIRMATION_DELAY_MS = 250;
export const ROLLBACK_READ_TIMEOUT_MS = 3000;
export const ROLLBACK_SWITCH_TIMEOUT_MS = 10_000;
export const ROLLBACK_BUDGET_SECONDS = 30;

export type ProbeHeaders = Readonly<Record<string, string>>;

export type ProbeOptions = {
  readonly confirmations?: number;
};

export type ManifestProbeVerdict =
  | 'pass'
  | 'fail'
  | { readonly kind: 'retry' | 'confirm'; readonly delayMs: number };

export type ProbeAttemptState = {
  readonly attempt: number;
  readonly staleAttempt: number;
  readonly matches: number;
};

export function nextProbeAttemptState(
  state: ProbeAttemptState,
  verdict: Exclude<ManifestProbeVerdict, 'pass' | 'fail'>
): { readonly staleAttempt: number; readonly matches: number } {
  return verdict.kind === 'confirm'
    ? { staleAttempt: state.staleAttempt, matches: state.matches + 1 }
    : { staleAttempt: state.staleAttempt + 1, matches: 0 };
}

export type HealthPorts = {
  readonly probe: (
    url: string,
    timeoutMs: number,
    headers?: ProbeHeaders,
    options?: ProbeOptions
  ) => Promise<boolean>;
  readonly sleep: (ms: number) => Promise<void>;
};

export function smokeWorstCaseSeconds(policy: SmokePolicy): number {
  const probing = policy.attempts * policy.probeTimeoutMs;
  const waiting = (policy.attempts - 1) * policy.intervalMs;
  return (probing + waiting) / 1000;
}

export function rollbackWorstCaseSeconds(options: {
  readonly reads: number;
}): number {
  const calls =
    options.reads * ROLLBACK_READ_TIMEOUT_MS + ROLLBACK_SWITCH_TIMEOUT_MS;
  return (
    (calls + ROLLBACK_CONFIRMATION_DELAY_MS) / 1000 +
    smokeWorstCaseSeconds(RECOVERY_SMOKE_POLICY)
  );
}

export async function smokeCheck(
  ports: HealthPorts,
  urls: readonly string[],
  policy: SmokePolicy = DEFAULT_SMOKE_POLICY
): Promise<readonly string[]> {
  if (urls.length === 0) throw new Error('No health probes configured');
  let failed = urls;
  for (let attempt = 1; attempt <= policy.attempts; attempt += 1) {
    const results = await Promise.all(
      urls.map(async (url) => {
        try {
          return await ports.probe(url, policy.probeTimeoutMs);
        } catch {
          return false;
        }
      })
    );
    failed = urls.filter((_, index) => results[index] !== true);
    if (failed.length === 0) return failed;
    if (attempt < policy.attempts) await ports.sleep(policy.intervalMs);
  }
  return failed;
}

export const GUEST_STARTUP_PATH = '/api/identity/anon/ensure';
export const MANIFEST_PATH = '/artifact-provenance.json';
export const MANIFEST_CONFIRMATION_DELAY_MS = 500;
const MANIFEST_PROPAGATION_RETRY_DELAYS_MS = [
  400, 800, 1200, 800, 1000, 1000, 2000, 2000, 2000, 2000, 2000, 2000, 2000,
  2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000,
] as const;
const MAX_MANIFEST_PROBE_ATTEMPTS =
  MANIFEST_PROPAGATION_RETRY_DELAYS_MS.length + 1;
const MANIFEST_RETRY_MIN_REMAINING_MS = 250;

const releaseManifestShape = shape({
  schemaVersion: literal(1),
  scope: literal('release'),
  commit: text,
  algorithm: literal('sha256'),
  files: list(shape({ path: text, sha256: isDigest })),
});

function isReleaseManifestBytes(bytes: Uint8Array): boolean {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return releaseManifestShape(parsed) && COMMIT_SHA.test(parsed.commit);
  } catch {
    return false;
  }
}

function manifestRetryDelayMs(options: {
  readonly attempt: number;
  readonly retryable: boolean;
  readonly bytes: Uint8Array;
  readonly remainingMs: number;
}): number | undefined {
  if (!options.retryable) return undefined;
  const delayMs = MANIFEST_PROPAGATION_RETRY_DELAYS_MS[options.attempt];
  if (
    delayMs === undefined ||
    !Number.isFinite(options.remainingMs) ||
    !isReleaseManifestBytes(options.bytes)
  ) {
    return undefined;
  }
  if (options.remainingMs > delayMs + MANIFEST_RETRY_MIN_REMAINING_MS)
    return delayMs;
  const shorterDelayMs = Math.floor(options.remainingMs / 2);
  return shorterDelayMs >= MANIFEST_PROPAGATION_RETRY_DELAYS_MS[0] &&
    options.remainingMs - shorterDelayMs > MANIFEST_RETRY_MIN_REMAINING_MS
    ? shorterDelayMs
    : undefined;
}

export type ProbeContext = {
  readonly url: string;
  readonly pathname: string;
  readonly expected: string | null;
  readonly retryable: boolean;
  readonly confirmations: number;
  readonly maxAttempts: number;
  readonly timeoutMs: number;
  readonly deadlineMs: number;
  readonly headers: ProbeHeaders;
};

export function createProbeContext(
  url: string,
  timeoutMs: number,
  headers: ProbeHeaders,
  options: { readonly nowMs: number; readonly confirmations?: number }
): ProbeContext {
  const confirmations = options.confirmations ?? 1;
  if (
    !Number.isSafeInteger(confirmations) ||
    confirmations < 1 ||
    confirmations > 10
  ) {
    throw new Error('Invalid probe confirmation count');
  }
  const { pathname, searchParams } = new URL(url);
  const expected =
    pathname === MANIFEST_PATH ? searchParams.get('sha256') : null;
  const retryable = pathname === MANIFEST_PATH && isDigest(expected);
  const requiredConfirmations = retryable ? confirmations : 1;
  return {
    url,
    pathname,
    expected,
    retryable,
    confirmations: requiredConfirmations,
    maxAttempts: retryable
      ? MAX_MANIFEST_PROBE_ATTEMPTS * requiredConfirmations
      : 1,
    timeoutMs,
    deadlineMs: options.nowMs + timeoutMs,
    headers,
  };
}

export async function checkManifestResponse(
  response: Response,
  context: {
    readonly staleAttempt: number;
    readonly matches: number;
    readonly confirmations: number;
    readonly expected: string | null;
    readonly retryable: boolean;
    readonly remainingMs: () => number;
  },
  report: (line: string) => void
): Promise<ManifestProbeVerdict> {
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > 10 * 1024 * 1024) {
    throw new Error('manifest response exceeds maximum allowed size');
  }
  const bytes = new Uint8Array(buffer, 0, buffer.byteLength);
  const observed = sha256(bytes);
  const remainingMs = context.remainingMs();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    report('Probe failed (manifest deadline exceeded)');
    return 'fail';
  }
  if (isDigest(context.expected) && observed === context.expected) {
    if (context.matches + 1 >= context.confirmations) return 'pass';
    if (
      remainingMs >
      MANIFEST_CONFIRMATION_DELAY_MS + MANIFEST_RETRY_MIN_REMAINING_MS
    ) {
      return { kind: 'confirm', delayMs: MANIFEST_CONFIRMATION_DELAY_MS };
    }
    report('Probe failed (manifest deadline exceeded)');
    return 'fail';
  }
  const delayMs = manifestRetryDelayMs({
    attempt: context.staleAttempt,
    retryable: context.retryable,
    bytes,
    remainingMs,
  });
  if (delayMs !== undefined) return { kind: 'retry', delayMs };
  report(`Probe failed (manifest, status 200, observed sha256:${observed})`);
  return 'fail';
}

const productEnvShape = shape({
  worker: shape({ name: text }),
  hosts: shape({ web: text, api: text }),
});

const identityShape = shape({
  brand: shape({ domain: text }),
  technical: shape({ namespace: text }),
});

export function productTargets(
  envFileJson: string,
  identityJson: string
): { readonly workerName: string; readonly healthUrls: readonly string[] } {
  const env = parseShape(
    productEnvShape,
    JSON.parse(envFileJson),
    'prd environment file'
  );
  const identity = parseShape(
    identityShape,
    JSON.parse(identityJson),
    'PRODUCT_IDENTITY_JSON'
  );
  const expand = (value: string) =>
    value
      .replaceAll('{namespace}', identity.technical.namespace)
      .replaceAll('{domain}', identity.brand.domain);
  return {
    workerName: expand(env.worker.name),
    healthUrls: [
      `https://${expand(env.hosts.web)}/api/health/ready`,
      `https://${expand(env.hosts.api)}/api/health/ready`,
      `https://${expand(env.hosts.web)}${GUEST_STARTUP_PATH}`,
    ],
  };
}

type HealthTargets = {
  readonly healthUrls: readonly string[];
  readonly manifest: string;
};

function candidateManifestUrl(candidate: HealthTargets): string {
  const [web] = candidate.healthUrls;
  if (!web || !/^[a-f0-9]{64}$/.test(candidate.manifest))
    throw new Error('Missing release health targets or asset digest');
  const manifest = new URL(MANIFEST_PATH, web);
  manifest.searchParams.set('sha256', candidate.manifest);
  return manifest.href;
}

export function candidateHealthUrls(
  candidate: HealthTargets
): readonly string[] {
  return [...candidate.healthUrls, candidateManifestUrl(candidate)];
}
