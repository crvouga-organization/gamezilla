// @io-wall-ok random network
import {
  wallSleep,
  wallTimeoutSignal,
} from '@platform/clock-shared/wall-timers';

export function artifactUrl(api: string, team: string, hash?: string): string {
  const param = team.startsWith('team_') ? 'teamId' : 'slug';
  const suffix = hash ? `/${hash}` : '';
  let end = api.length;
  for (let i = api.length - 1; i >= 0 && api.charCodeAt(i) === 47; i -= 1) {
    end = i;
  }
  const base = end === api.length ? api : api.slice(0, end);
  return `${base}/v8/artifacts${suffix}?${param}=${encodeURIComponent(team)}`;
}

const REMOTE_LOOKUP_TIMEOUT_MS = 10_000;
const RATE_LIMIT_ATTEMPTS = 6;
const RATE_LIMIT_MAX_WAIT_MS = 8_000;

function rateLimitWaitMs(res: Response, attempt: number): number {
  const after = Number(res.headers.get('retry-after'));
  const wait =
    Number.isFinite(after) && after > 0
      ? after * 1000
      : 250 * 2 ** (attempt - 1);
  return Math.min(wait, RATE_LIMIT_MAX_WAIT_MS);
}

export async function retryRateLimited(
  request: () => Promise<Response>,
  sleep: (ms: number) => Promise<unknown> = wallSleep,
  attempts: number = RATE_LIMIT_ATTEMPTS
): Promise<Response> {
  for (let attempt = 1; attempt < attempts; attempt++) {
    const res = await request();
    if (res.status !== 429) return res;
    await res.body?.cancel();
    await sleep(rateLimitWaitMs(res, attempt));
  }
  return request();
}

export function requestArtifact(
  url: string,
  token: string,
  init: RequestInit,
  timeoutMs: number
) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return retryRateLimited(() =>
    fetch(url, {
      ...init,
      headers,
      signal: wallTimeoutSignal(timeoutMs),
    })
  );
}

export async function downloadArtifact(
  env: NodeJS.ProcessEnv,
  hash: string,
  timeoutMs: number
): Promise<Uint8Array | null> {
  const url = artifactUrl(
    env['TURBO_API'] ?? '',
    env['TURBO_TEAM'] ?? '',
    hash
  );
  const res = await requestArtifact(
    url,
    env['TURBO_TOKEN'] ?? '',
    { method: 'GET' },
    timeoutMs
  );
  if (!res.ok) {
    await res.body?.cancel();
    return null;
  }
  return new Uint8Array(await res.arrayBuffer());
}

function isArtifact(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !('error' in value) &&
    'size' in value &&
    typeof value.size === 'number' &&
    value.size >= 0 &&
    'taskDurationMs' in value &&
    typeof value.taskDurationMs === 'number'
  );
}

const MAX_LOOKUP_STEPS = 1_000_000;
const LOOKUP_BATCH_SIZE = 32;
const LOOKUP_BATCHES_PER_WAVE = 4;

function fetchLookup(
  url: string,
  env: NodeJS.ProcessEnv,
  hashes: readonly string[]
): Promise<Response | null> {
  return requestArtifact(
    url,
    env['TURBO_TOKEN'] ?? '',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hashes }),
    },
    REMOTE_LOOKUP_TIMEOUT_MS
  ).catch(() => null);
}

async function responseEntries(
  res: Response | null
): Promise<Map<string, unknown>> {
  if (!res?.ok) {
    await res?.body?.cancel();
    return new Map();
  }
  const data: unknown = await res.json().catch(() => null);
  return new Map(
    Object.entries(typeof data === 'object' && data !== null ? data : {})
  );
}

function observedStatus(
  res: Response | null,
  hit: boolean,
  entry: unknown
): number {
  if (res?.ok) return hit ? 200 : entry === null ? 404 : 0;
  return res?.status ?? 0;
}

async function recordChunk(
  chunk: readonly string[],
  res: Response | null,
  observe: ((status: number, hash: string) => void) | undefined
): Promise<string[]> {
  const entries = await responseEntries(res);
  const hits: string[] = [];
  for (const hash of chunk) {
    const entry: unknown = entries.get(hash);
    const hit = isArtifact(entry);
    if (hit) hits.push(hash);
    observe?.(observedStatus(res, hit, entry), hash);
  }
  return hits;
}

async function lookupBatch(
  url: string,
  env: NodeJS.ProcessEnv,
  hashes: readonly string[],
  observe: ((status: number, hash: string) => void) | undefined
): Promise<Set<string>> {
  const found = new Set<string>();
  const pending: (readonly string[])[] = [hashes];
  for (let steps = 0; steps < MAX_LOOKUP_STEPS; steps++) {
    const chunk = pending.pop();
    if (chunk === undefined) return found;
    const res = await fetchLookup(url, env, chunk);
    if (res?.status === 400 && chunk.length > 1) {
      await res.body?.cancel();
      const middle = Math.ceil(chunk.length / 2);
      pending.push(chunk.slice(middle), chunk.slice(0, middle));
      continue;
    }
    for (const hit of await recordChunk(chunk, res, observe)) found.add(hit);
  }
  throw new Error(
    `turbo-preflight: artifact lookup exceeds ${MAX_LOOKUP_STEPS} steps`
  );
}

export function wallArtifactQuery(
  env: NodeJS.ProcessEnv,
  observe?: (status: number, hash: string) => void
): (hashes: readonly string[]) => Promise<ReadonlySet<string>> {
  const url = artifactUrl(env['TURBO_API'] ?? '', env['TURBO_TEAM'] ?? '');
  return async (hashes) => {
    const found = new Set<string>();
    const waveSize = LOOKUP_BATCH_SIZE * LOOKUP_BATCHES_PER_WAVE;
    const waves = Math.ceil(hashes.length / waveSize);
    for (let wave = 0; wave < waves; wave++) {
      const requests: Promise<ReadonlySet<string>>[] = [];
      for (let slot = 0; slot < LOOKUP_BATCHES_PER_WAVE; slot++) {
        const from = wave * waveSize + slot * LOOKUP_BATCH_SIZE;
        if (from >= hashes.length) break;
        requests.push(
          lookupBatch(
            url,
            env,
            hashes.slice(from, from + LOOKUP_BATCH_SIZE),
            observe
          )
        );
      }
      for (const entries of await Promise.all(requests))
        for (const hash of entries) found.add(hash);
    }
    return found;
  };
}

export function createProbeHash(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
