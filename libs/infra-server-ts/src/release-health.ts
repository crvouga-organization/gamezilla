export const SMOKE_ATTEMPTS = 6;
export const SMOKE_INTERVAL_MS = 8000;
export const SMOKE_PROBE_TIMEOUT_MS = 5000;

export type SmokePolicy = {
  readonly attempts: number;
  readonly intervalMs: number;
  readonly probeTimeoutMs: number;
};

export const DEFAULT_SMOKE_POLICY: SmokePolicy = {
  attempts: SMOKE_ATTEMPTS,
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

export type HealthPorts = {
  readonly probe: (
    url: string,
    timeoutMs: number,
    headers?: ProbeHeaders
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

export function candidateHealthUrls(candidate: {
  readonly healthUrls: readonly string[];
  readonly manifest: string;
}): readonly string[] {
  const [web] = candidate.healthUrls;
  if (!web || !/^[a-f0-9]{64}$/.test(candidate.manifest))
    throw new Error('Missing release health targets or asset digest');
  const manifest = new URL('/artifact-provenance.json', web);
  manifest.searchParams.set('sha256', candidate.manifest);
  return [...candidate.healthUrls, manifest.href];
}

export function trafficWindowMs(canary?: {
  readonly canarySamples: number;
  readonly probeTimeoutMs: number;
  readonly sampleIntervalMs: number;
  readonly settleMs: number;
}): number {
  const full =
    ROLLBACK_SWITCH_TIMEOUT_MS +
    2 * ROLLBACK_READ_TIMEOUT_MS +
    1000 *
      (smokeWorstCaseSeconds(PROMOTION_SMOKE_POLICY) + ROLLBACK_BUDGET_SECONDS);
  if (!canary) return full;
  return (
    full +
    ROLLBACK_SWITCH_TIMEOUT_MS +
    2 * ROLLBACK_READ_TIMEOUT_MS +
    canary.canarySamples * canary.probeTimeoutMs +
    (canary.canarySamples - 1) * canary.sampleIntervalMs +
    canary.settleMs
  );
}
