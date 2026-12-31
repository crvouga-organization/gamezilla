import type { Clock } from '@platform/clock-shared/types';

import type { HttpFetch } from './types';

export type HealthProbeResult = {
  readonly ok: boolean;
  readonly latencyMs: number;
};

function jsonStatusIsOk(json: unknown): boolean {
  return (
    json !== null &&
    typeof json === 'object' &&
    'status' in json &&
    json.status === 'ok'
  );
}

export async function probeHealthEndpoint(args: {
  readonly healthUrl: string;
  readonly fetch: HttpFetch;
  readonly clock: Clock;
  readonly signal?: AbortSignal;
}): Promise<HealthProbeResult> {
  const t0 = args.clock.now();
  const res = await args.fetch(args.healthUrl, {
    method: 'GET',
    ...(args.signal !== undefined ? { signal: args.signal } : {}),
  });
  const latencyMs = Math.round(args.clock.now() - t0);
  if (!res.ok) {
    await res.body?.cancel();
    return { ok: false, latencyMs };
  }
  try {
    const json: unknown = await res.json();
    return { ok: jsonStatusIsOk(json), latencyMs };
  } catch {
    return { ok: false, latencyMs };
  }
}

export function nextBackoffMs(current: number, max: number): number {
  const doubled = current * 2;
  return doubled > max ? max : doubled;
}

export function jitteredBackoffMs(
  delayMs: number,
  random: (() => number) | undefined
): number {
  if (random === undefined) return delayMs;
  return Math.floor(delayMs * (0.5 + 0.5 * random()));
}
