import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';
import { resolveWebClientOrigin } from '@libs/app-root-shared-ts/web-client-origin';
import type { ApiHonoEnv } from '@libs/auth-shared-ts/api-hono-env';
import type { AuthContext } from '@libs/auth-shared-ts/types';
import { serviceName } from '@libs/product-identity-shared-ts/technical-names';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  sanitizeBrowserOtlp,
  stampBrowserTraceResource,
} from '@pkgs/observability-root-server-ts/browser-otlp';
import { otlpAuthorization } from '@pkgs/observability-root-shared-ts/otlp-auth';
import type { Context, Hono } from 'hono';

const BROWSER_SERVICE_NAME = serviceName('client');

type IngressContext = Context<ApiHonoEnv<AuthContext>>;

const MAX_BROWSER_TELEMETRY_BYTES = 512 * 1024;
const TELEMETRY_RATE_WINDOW_MS = 60_000;
const TELEMETRY_RATE_LIMIT = 120;
const TELEMETRY_MAX_BUCKETS = 1_000;
type Signal = 'traces' | 'logs' | 'metrics';
export type BrowserTelemetryEnv = Pick<
  ServerEnv,
  | 'serverUrl'
  | 'protection'
  | 'fetch'
  | 'ingestBrowserMetrics'
  | 'observabilityCollectorUrl'
  | 'observabilityLogsUrl'
  | 'observabilityMetricsUrl'
  | 'observabilityEnvironment'
  | 'observabilityCollectorUser'
  | 'observabilityCollectorToken'
> & {
  readonly now: () => number;
};

type TelemetryRateBucket = { count: number; resetAt: number };
const telemetryRateBuckets = new WeakMap<
  BrowserTelemetryEnv,
  Map<string, TelemetryRateBucket>
>();

function clientRateKey(c: IngressContext): string {
  const ip =
    c.req.header('cf-connecting-ip')?.trim() ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    '';
  const origin = c.req.header('origin')?.trim().replace(/\/$/, '') ?? '';
  return ip.length > 0 ? ip : origin.length > 0 ? origin : 'anonymous';
}

function isRateLimited(c: IngressContext, env: BrowserTelemetryEnv): boolean {
  const nowMs = env.now();
  let buckets = telemetryRateBuckets.get(env);
  if (buckets === undefined) {
    buckets = new Map();
    telemetryRateBuckets.set(env, buckets);
  }
  if (buckets.size > TELEMETRY_MAX_BUCKETS) {
    for (const [k, b] of buckets) {
      if (b.resetAt <= nowMs) buckets.delete(k);
    }
  }
  const key = clientRateKey(c);
  const existing = buckets.get(key);
  if (existing === undefined || existing.resetAt <= nowMs) {
    buckets.set(key, { count: 1, resetAt: nowMs + TELEMETRY_RATE_WINDOW_MS });
    return false;
  }
  if (existing.count >= TELEMETRY_RATE_LIMIT) return true;
  existing.count += 1;
  return false;
}
export function mountBrowserTelemetryIngress(
  shell: Hono<ApiHonoEnv<AuthContext>>,
  env: BrowserTelemetryEnv
): void {
  shell.post('/observability/v1/:signal', async (c) => {
    const signal = c.req.param('signal');
    if (!isSignal(signal))
      return c.json({ error: 'observability_signal_denied' }, 404);
    const endpoints = {
      traces: env.observabilityCollectorUrl,
      logs: env.observabilityLogsUrl,
      metrics: env.observabilityMetricsUrl,
    };
    const endpoint = endpoints[signal]?.trim();
    const acceptsLocalMetrics =
      signal === 'metrics' && env.ingestBrowserMetrics !== undefined;
    if (
      !acceptsLocalMetrics &&
      (endpoint === undefined || endpoint.length === 0)
    ) {
      return c.json({ error: 'observability_unavailable' }, 503);
    }
    const denied = preflightDenied(c, env);
    if (denied !== undefined) return denied;
    if (isRateLimited(c, env))
      return c.json({ error: 'observability_rate_limited' }, 429);
    const body = await readBoundedBody(c.req.raw, MAX_BROWSER_TELEMETRY_BYTES);
    if (body === null) {
      return c.json({ error: 'observability_payload_too_large' }, 413);
    }
    const outgoingBody = diagnosticBody(body, signal, env);
    if (outgoingBody === undefined)
      return c.json({ error: 'observability_schema_denied' }, 422);
    return forwardTelemetrySignal({
      env,
      signal,
      endpoint,
      outgoingBody,
    });
  });
}

async function forwardTelemetrySignal(input: {
  readonly env: BrowserTelemetryEnv;
  readonly signal: Signal;
  readonly endpoint: string | undefined;
  readonly outgoingBody: ArrayBuffer;
}): Promise<Response> {
  const { env, signal, endpoint, outgoingBody } = input;
  if (signal === 'metrics' && env.ingestBrowserMetrics !== undefined) {
    const ingested = await env.ingestBrowserMetrics(outgoingBody);
    await ingested.body?.cancel();
    return new Response(null, { status: ingested.ok ? 200 : ingested.status });
  }
  if (endpoint === undefined || endpoint.length === 0) {
    return new Response(null, { status: 503 });
  }
  const headers = new Headers({ 'content-type': 'application/json' });
  const authorization = otlpAuthorization({
    user: env.observabilityCollectorUser,
    token: env.observabilityCollectorToken,
  });
  if (authorization !== undefined) {
    headers.set('authorization', authorization);
  }
  const response = await env.fetch(endpoint, {
    method: 'POST',
    headers,
    body: outgoingBody,
  });
  await response.body?.cancel();
  return new Response(null, { status: response.status });
}

async function readBoundedBody(
  request: Request,
  maxBytes: number
): Promise<ArrayBuffer | null> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (request.body === null) return new ArrayBuffer(0);
  const reader = request.body.getReader();
  try {
    const chunks = await readChunksWithin(reader, maxBytes);
    return chunks === null ? null : concatChunks(chunks);
  } finally {
    reader.releaseLock();
  }
}

async function readChunksWithin(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array[] | null> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (let read = 0; read <= maxBytes; read++) {
    const next = await reader.read();
    if (next.done) return chunks;
    total += next.value.byteLength;
    if (total > maxBytes) break;
    chunks.push(next.value);
  }
  await reader.cancel('observability payload too large');
  return null;
}

function concatChunks(chunks: readonly Uint8Array[]): ArrayBuffer {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  assert.nonNegativeInteger(
    total,
    'telemetry payload byte length must be a non-negative integer'
  );
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body.buffer;
}

function isSignal(value: string): value is Signal {
  return ['traces', 'logs', 'metrics'].includes(value);
}

function allowedBrowserOrigins(
  env: BrowserTelemetryEnv
): ReadonlySet<string> | null {
  if (env.protection !== 'production') return null;
  if (env.serverUrl === null) return new Set();
  const allowed = new Set<string>([
    'https://localhost',
    'capacitor://localhost',
  ]);
  const primary = resolveWebClientOrigin(env.serverUrl);
  allowed.add(primary);
  if (URL.canParse(primary)) {
    const u = new URL(primary);
    if (u.hostname.startsWith('www.')) {
      allowed.add(
        `${u.protocol}//${u.hostname.slice(4)}${u.port ? `:${u.port}` : ''}`
      );
    }
  }
  return allowed;
}

function originDenied(c: IngressContext, env: BrowserTelemetryEnv): boolean {
  const allowed = allowedBrowserOrigins(env);
  if (allowed === null) return false;
  const requestOrigin = c.req.header('origin')?.trim().replace(/\/$/, '');
  return requestOrigin === undefined || !allowed.has(requestOrigin);
}

function contentTypeDenied(c: IngressContext): boolean {
  const contentType = c.req.header('content-type')?.toLowerCase() ?? '';
  const isJson = contentType.startsWith('application/json');
  return !isJson || Boolean(c.req.header('content-encoding'));
}

function preflightDenied(
  c: IngressContext,
  env: BrowserTelemetryEnv
): Response | undefined {
  if (originDenied(c, env))
    return c.json({ error: 'observability_origin_denied' }, 403);
  if (contentTypeDenied(c))
    return c.json({ error: 'observability_content_type_denied' }, 415);
  return undefined;
}

function diagnosticBody(
  body: ArrayBuffer,
  signal: Signal,
  env: BrowserTelemetryEnv
): ArrayBuffer | undefined {
  const identity = {
    serviceName: BROWSER_SERVICE_NAME,
    environment: env.observabilityEnvironment ?? 'local',
  };
  if (signal === 'traces') {
    try {
      const stamped = stampBrowserTraceResource(
        JSON.parse(new TextDecoder().decode(body)),
        identity
      );
      return stamped === undefined
        ? undefined
        : new TextEncoder().encode(JSON.stringify(stamped)).buffer;
    } catch {
      return undefined;
    }
  }
  try {
    const safe = sanitizeBrowserOtlp(
      JSON.parse(new TextDecoder().decode(body)),
      signal,
      identity
    );
    return safe === undefined
      ? undefined
      : new TextEncoder().encode(JSON.stringify(safe)).buffer;
  } catch {
    return undefined;
  }
}
