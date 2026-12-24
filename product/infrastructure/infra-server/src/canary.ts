import type { Deployment } from './cloudflare-wire.ts';
import type { HealthPorts, ProbeHeaders } from './release-health.ts';
import { fieldOf, isJsonRecord } from './wire-shape.ts';

export type CanaryPolicy = {
  readonly canaryPercentage: number;
  readonly baselineSamples: number;
  readonly canarySamples: number;
  readonly canaryWarmupSamples: number;
  readonly sampleIntervalMs: number;
  readonly probeTimeoutMs: number;
  readonly settleMs: number;
  readonly propagationTimeoutMs: number;
  readonly maxErrorRate: number;
  readonly maxLatencyMultiplier: number;
  readonly minLatencyHeadroomMs: number;
  readonly absoluteLatencyCeilingMs: number;
  readonly toleratedSlowProbes: number;
};

export type ProbeWindow = {
  readonly total: number;
  readonly failures: number;
  readonly errorRate: number;
  readonly latenciesMs: readonly number[];
  readonly p95Ms: number;
};

export type CanaryVerdict =
  | { readonly ok: true; readonly summary: string }
  | { readonly ok: false; readonly reason: string };

export type CanaryPorts = HealthPorts & {
  readonly now?: () => number;
};

export const DEFAULT_CANARY_POLICY: CanaryPolicy = {
  canaryPercentage: 10,
  baselineSamples: 2,
  canarySamples: 4,
  canaryWarmupSamples: 1,
  sampleIntervalMs: 500,
  probeTimeoutMs: 5000,
  settleMs: 6000,
  propagationTimeoutMs: 36_000,
  maxErrorRate: 0,
  maxLatencyMultiplier: 3,
  minLatencyHeadroomMs: 1000,
  absoluteLatencyCeilingMs: 4000,
  toleratedSlowProbes: 1,
};

function isPassingCheckGroup(group: unknown): boolean {
  return (
    Array.isArray(group) &&
    group.length > 0 &&
    group.every((entry) => {
      const duration = fieldOf(entry, 'observedValue');
      return (
        fieldOf(entry, 'status') === 'pass' &&
        typeof duration === 'number' &&
        Number.isFinite(duration) &&
        duration >= 0
      );
    })
  );
}

export function isReadinessBody(body: unknown): boolean {
  if (fieldOf(body, 'status') !== 'pass') return false;
  const checks = fieldOf(body, 'checks');
  if (!isJsonRecord(checks)) return false;
  const groups = Object.values(checks);
  return (
    Object.hasOwn(checks, 'postgres:responseTime') &&
    groups.every(isPassingCheckGroup)
  );
}

const READINESS_CLOCK_SKEW_MS = 2000;
type ProbeTiming = {
  readonly startedAtMs: number;
  readonly finishedAtMs: number;
  readonly timeoutMs: number;
};

function withinProbe(time: unknown, timing: ProbeTiming): boolean {
  if (typeof time !== 'string') return false;
  const observed = Date.parse(time);
  return (
    Number.isFinite(observed) &&
    new Date(observed).toISOString() === time &&
    observed >= timing.startedAtMs - READINESS_CLOCK_SKEW_MS &&
    observed <= timing.finishedAtMs + READINESS_CLOCK_SKEW_MS
  );
}

function hasProductionMeasurement(
  group: unknown,
  componentType: string,
  timing: ProbeTiming
): boolean {
  if (!Array.isArray(group) || group.length !== 1) return false;
  const entry: unknown = group[0];
  const time = fieldOf(entry, 'time');
  return (
    fieldOf(entry, 'componentType') === componentType &&
    fieldOf(entry, 'observedUnit') === 'ms' &&
    fieldOf(entry, 'output') === undefined &&
    withinProbe(time, timing)
  );
}

function hasValidTiming({ startedAtMs, finishedAtMs, timeoutMs }: ProbeTiming) {
  return (
    Number.isFinite(startedAtMs) &&
    Number.isFinite(finishedAtMs) &&
    Number.isFinite(timeoutMs) &&
    timeoutMs > 0 &&
    finishedAtMs >= startedAtMs &&
    finishedAtMs - startedAtMs <= timeoutMs
  );
}

export function isReadinessBodyForProduction(
  body: unknown,
  headers: Headers,
  timing: ProbeTiming
): boolean {
  if (!hasValidTiming(timing)) return false;
  const type = headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  const cache = headers.get('cache-control')?.toLowerCase().split(',');
  if (
    type !== 'application/health+json' ||
    !cache?.some((directive) => directive.trim() === 'no-store')
  )
    return false;
  if (!isReadinessBody(body)) return false;
  const checks = fieldOf(body, 'checks');
  return (
    hasProductionMeasurement(
      fieldOf(checks, 'postgres:responseTime'),
      'datastore',
      timing
    ) &&
    hasProductionMeasurement(
      fieldOf(checks, 'pubsub:responseTime'),
      'component',
      timing
    )
  );
}

export function probeLabel(url: string): string {
  try {
    const target = new URL(url);
    if (
      target.protocol === 'https:' &&
      target.hostname.length <= 253 &&
      target.pathname === '/api/health/ready'
    )
      return target.origin + '/api/health/ready';
  } catch {
    return 'invalid probe target';
  }
  return 'production probe';
}

export function canaryMessage(commit: string, percentage: number): string {
  return `canary ${String(percentage)}%: ${commit}`;
}

export function requireCanaryTraffic(
  latest: Deployment | undefined,
  candidate: { readonly versionId: string; readonly commit: string },
  previousVersionId: string,
  candidatePct: number
): Deployment {
  if (
    latest?.annotations?.['workers/message'] !==
      canaryMessage(candidate.commit, candidatePct) ||
    latest.versions.length !== 2 ||
    !latest.versions.some(
      (v) =>
        v.version_id === previousVersionId &&
        v.percentage === 100 - candidatePct
    ) ||
    !latest.versions.some(
      (v) =>
        v.version_id === candidate.versionId && v.percentage === candidatePct
    )
  ) {
    throw new Error(
      'Production moved during the canary. Refusing to overwrite traffic.'
    );
  }
  return latest;
}

export function versionOverride(
  workerName: string,
  versionId: string
): ProbeHeaders {
  return {
    'Cloudflare-Workers-Version-Overrides': `${workerName}="${versionId}"`,
  };
}

export function canaryRollbackMessage(commit: string, reason: string): string {
  const category = reason.startsWith('p95 latency')
    ? 'latency regression'
    : reason;
  return `rollback: ${commit} failed canary (${category})`;
}

function percentile95(sorted: readonly number[]): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.ceil(sorted.length * 0.95) - 1
  );
  return sorted[index] ?? 0;
}

type WindowOptions = {
  readonly samples: number;
  readonly intervalMs: number;
  readonly probeTimeoutMs: number;
  readonly warmupSamples?: number;
  readonly headers?: ProbeHeaders;
  readonly latencyUrls?: readonly string[];
};

type ProbeResult = {
  readonly url: string;
  readonly ok: boolean;
  readonly elapsed: number;
};

function requireWindow(urls: readonly string[], options: WindowOptions): void {
  if (
    urls.length === 0 ||
    !Number.isSafeInteger(options.samples) ||
    options.samples < 1
  ) {
    throw new Error('Canary requires a non-empty probe window');
  }
  const warmup = options.warmupSamples ?? 0;
  if (
    !Number.isSafeInteger(warmup) ||
    warmup < 0 ||
    warmup >= options.samples
  ) {
    throw new Error('Canary warm-up must leave at least one measured sample');
  }
}

function requireLatencyUrls(
  urls: readonly string[],
  latencyUrls: readonly string[] | undefined
): ReadonlySet<string> | undefined {
  if (latencyUrls === undefined) return undefined;
  const probed = new Set(urls);
  if (latencyUrls.length === 0 || !latencyUrls.every((u) => probed.has(u))) {
    throw new Error(
      'Canary latency targets must be a non-empty subset of probed URLs'
    );
  }
  return new Set(latencyUrls);
}

function measuredLatencies(
  round: readonly ProbeResult[],
  latencyTargets: ReadonlySet<string> | undefined
): readonly number[] {
  return round
    .filter(
      (result) => latencyTargets === undefined || latencyTargets.has(result.url)
    )
    .map((result) => result.elapsed);
}

async function probeRound(
  ports: CanaryPorts,
  urls: readonly string[],
  options: WindowOptions
): Promise<readonly ProbeResult[]> {
  const now = ports.now ?? (() => Number.NaN);
  return Promise.all(
    urls.map(async (url) => {
      const started = now();
      const ok = await ports
        .probe(url, options.probeTimeoutMs, options.headers)
        .catch(() => false);
      const elapsed = now() - started;
      return Number.isFinite(elapsed) && elapsed >= 0
        ? { url, ok, elapsed }
        : { url, ok: false, elapsed: options.probeTimeoutMs };
    })
  );
}

export async function measureWindow(
  ports: CanaryPorts,
  urls: readonly string[],
  options: WindowOptions
): Promise<ProbeWindow> {
  requireWindow(urls, options);
  const latencyTargets = requireLatencyUrls(urls, options.latencyUrls);
  const warmupSamples = options.warmupSamples ?? 0;
  const latenciesMs: number[] = [];
  let total = 0;
  let failures = 0;
  for (let sample = 0; sample < options.samples; sample += 1) {
    if (sample > 0 && options.intervalMs > 0) {
      await ports.sleep(options.intervalMs);
    }
    const round = await probeRound(ports, urls, options);
    total += round.length;
    failures += round.filter((result) => !result.ok).length;
    if (sample >= warmupSamples) {
      latenciesMs.push(...measuredLatencies(round, latencyTargets));
    }
  }
  const sorted = [...latenciesMs].sort((a, b) => a - b);
  return {
    total,
    failures,
    errorRate: failures / Math.max(1, total),
    latenciesMs: sorted,
    p95Ms: percentile95(sorted),
  };
}

export function compareCanaryToBaseline(
  baseline: ProbeWindow,
  canary: ProbeWindow,
  policy: CanaryPolicy = DEFAULT_CANARY_POLICY
): CanaryVerdict {
  if (baseline.total === 0 || canary.total === 0 || baseline.failures > 0) {
    return {
      ok: false,
      reason: 'missing or unhealthy baseline or empty canary',
    };
  }
  if (
    canary.errorRate > policy.maxErrorRate ||
    canary.errorRate > baseline.errorRate
  ) {
    return {
      ok: false,
      reason: `error rate ${(canary.errorRate * 100).toFixed(1)}% exceeded baseline ${(baseline.errorRate * 100).toFixed(1)}%`,
    };
  }
  const relativeLimitMs = Math.max(
    baseline.p95Ms * policy.maxLatencyMultiplier,
    baseline.p95Ms + policy.minLatencyHeadroomMs
  );
  const budgetMs = Math.min(policy.absoluteLatencyCeilingMs, relativeLimitMs);
  const slowProbes = canary.latenciesMs.filter(
    (latency) => latency > budgetMs
  ).length;
  if (canary.p95Ms > budgetMs && slowProbes > policy.toleratedSlowProbes) {
    return {
      ok: false,
      reason: `p95 latency ${String(canary.p95Ms)}ms exceeded budget ${String(budgetMs)}ms (baseline ${String(baseline.p95Ms)}ms; ${String(slowProbes)} of ${String(canary.latenciesMs.length)} measured probes over budget)`,
    };
  }
  return {
    ok: true,
    summary: `canary ok (${String(canary.failures)}/${String(canary.total)} failed, p95 ${String(canary.p95Ms)}ms vs baseline ${String(baseline.p95Ms)}ms)`,
  };
}
