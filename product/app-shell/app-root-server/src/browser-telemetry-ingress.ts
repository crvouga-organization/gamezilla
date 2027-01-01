import { assert } from '@platform/assert-shared/singleton';
import {
  sanitizeBrowserOtlp,
  stampBrowserTraceResource,
} from '@platform/observability-server/browser-otlp';
import { TELEMETRY_SHARE_HEADER } from '@platform/observability-shared/telemetry-share';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import { resolveWebClientOrigin } from '@product/app-root-shared/web-client-origin';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import type { AuthContext } from '@product/auth-shared/types';
import { serviceName } from '@product/product-identity-shared/technical-names';
import type { Context, Hono } from 'hono';
import {
  allowEdgeRateLimit,
  EDGE_RATE_LIMIT_PERIOD_SECONDS,
  requestClientKey,
} from './doorbell-route';

const BROWSER_SERVICE_NAME = serviceName('client');

type IngressContext = Context<ApiHonoEnv<AuthContext>>;

const MAX_BROWSER_TELEMETRY_BYTES = 512 * 1024;
const TELEMETRY_RATE_WINDOW_MS = 60_000;
const TELEMETRY_RATE_LIMIT = 120;
const TELEMETRY_CLIENT_MAX_BYTES_PER_MINUTE = 4 * 1024 * 1024;
const TELEMETRY_GLOBAL_RATE_LIMIT = 1_200;
const TELEMETRY_GLOBAL_MAX_BYTES_PER_MINUTE = 8 * 1024 * 1024;
const TELEMETRY_MAX_BUCKETS = 1_000;
const TELEMETRY_OVERFLOW_KEY = '__overflow__';
const TELEMETRY_GLOBAL_KEY = '__global__';
type Signal = 'traces' | 'logs' | 'metrics';
export type BrowserTelemetryEnv = Pick<
  ServerEnv,
  | 'serverUrl'
  | 'protection'
  | 'fetch'
  | 'ingestBrowserMetrics'
  | 'telemetryExport'
  | 'observabilityEnvironment'
> & {
  readonly now: () => number;
};

type TelemetryRateBucket = { count: number; bytes: number; resetAt: number };
type TelemetryLimiterState = {
  readonly clients: Map<string, TelemetryRateBucket>;
  global: TelemetryRateBucket;
};
const telemetryRateState = new WeakMap<
  BrowserTelemetryEnv,
  TelemetryLimiterState
>();

function getLimiterState(env: BrowserTelemetryEnv): TelemetryLimiterState {
  let state = telemetryRateState.get(env);
  if (state === undefined) {
    state = {
      clients: new Map(),
      global: { count: 0, bytes: 0, resetAt: 0 },
    };
    telemetryRateState.set(env, state);
  }
  return state;
}

function resolveClientBucketKey(
  clients: Map<string, TelemetryRateBucket>,
  key: string,
  nowMs: number
): string {
  if (clients.size >= TELEMETRY_MAX_BUCKETS && !clients.has(key)) {
    for (const [k, b] of clients) {
      if (b.resetAt <= nowMs) clients.delete(k);
    }
  }
  return clients.size >= TELEMETRY_MAX_BUCKETS && !clients.has(key)
    ? TELEMETRY_OVERFLOW_KEY
    : key;
}

function reserveCount(
  buckets: Map<string, TelemetryRateBucket>,
  key: string,
  limit: number,
  nowMs: number
): TelemetryRateBucket | null {
  const existing = buckets.get(key);
  if (existing === undefined || existing.resetAt <= nowMs) {
    const fresh: TelemetryRateBucket = {
      count: 1,
      bytes: 0,
      resetAt: nowMs + TELEMETRY_RATE_WINDOW_MS,
    };
    buckets.set(key, fresh);
    return fresh;
  }
  if (existing.count >= limit) return null;
  existing.count += 1;
  return existing;
}

function reserveGlobalCount(
  state: TelemetryLimiterState,
  nowMs: number
): TelemetryRateBucket | null {
  if (state.global.resetAt <= nowMs) {
    state.global = {
      count: 1,
      bytes: 0,
      resetAt: nowMs + TELEMETRY_RATE_WINDOW_MS,
    };
    return state.global;
  }
  if (state.global.count >= TELEMETRY_GLOBAL_RATE_LIMIT) return null;
  state.global.count += 1;
  return state.global;
}

function admitRequest(
  c: IngressContext,
  env: BrowserTelemetryEnv
): {
  readonly client: TelemetryRateBucket;
  readonly global: TelemetryRateBucket;
} | null {
  const nowMs = env.now();
  const state = getLimiterState(env);
  if (
    state.global.resetAt > nowMs &&
    state.global.count >= TELEMETRY_GLOBAL_RATE_LIMIT
  )
    return null;
  const key = resolveClientBucketKey(state.clients, requestClientKey(c), nowMs);
  assert.ok(key !== TELEMETRY_GLOBAL_KEY, 'reserved telemetry bucket key');
  const existing = state.clients.get(key);
  if (
    existing !== undefined &&
    existing.resetAt > nowMs &&
    existing.count >= TELEMETRY_RATE_LIMIT
  ) {
    return null;
  }
  const global = reserveGlobalCount(state, nowMs);
  const client = reserveCount(state.clients, key, TELEMETRY_RATE_LIMIT, nowMs);
  if (global === null || client === null) return null;
  return { client, global };
}

function admitBytes(
  buckets: {
    readonly client: TelemetryRateBucket;
    readonly global: TelemetryRateBucket;
  },
  byteLength: number
): boolean {
  assert.nonNegativeInteger(byteLength, 'telemetry body size must be valid');
  if (buckets.global.bytes + byteLength > TELEMETRY_GLOBAL_MAX_BYTES_PER_MINUTE)
    return false;
  if (buckets.client.bytes + byteLength > TELEMETRY_CLIENT_MAX_BYTES_PER_MINUTE)
    return false;
  buckets.global.bytes += byteLength;
  buckets.client.bytes += byteLength;
  return true;
}

function signalUnavailable(signal: Signal, env: BrowserTelemetryEnv): boolean {
  const aggregatesMetrics =
    signal === 'metrics' && env.ingestBrowserMetrics !== undefined;
  return !aggregatesMetrics && env.telemetryExport === undefined;
}

async function admitTelemetryRateLimits(
  c: IngressContext,
  env: BrowserTelemetryEnv,
  signal: Signal
): Promise<
  | {
      readonly ok: true;
      readonly buckets: {
        readonly client: TelemetryRateBucket;
        readonly global: TelemetryRateBucket;
      };
    }
  | { readonly ok: false; readonly response: Response }
> {
  const buckets = admitRequest(c, env);
  if (buckets === null) {
    return {
      ok: false,
      response: c.json({ error: 'observability_rate_limited' }, 429),
    };
  }
  const edgeAllowed = await allowEdgeRateLimit(
    c.env?.TELEMETRY_LIMITER,
    `telemetry:${signal}`,
    requestClientKey(c)
  );
  if (!edgeAllowed) {
    c.header('retry-after', String(EDGE_RATE_LIMIT_PERIOD_SECONDS));
    return {
      ok: false,
      response: c.json({ error: 'observability_rate_limited' }, 429),
    };
  }
  return { ok: true, buckets };
}

async function handleTelemetryPost(
  c: IngressContext,
  env: BrowserTelemetryEnv
): Promise<Response> {
  const signal = c.req.param('signal');
  if (signal === undefined || !isSignal(signal))
    return c.json({ error: 'observability_signal_denied' }, 404);
  if (signalUnavailable(signal, env))
    return c.json({ error: 'observability_unavailable' }, 503);
  const denied = preflightDenied(c, env);
  if (denied !== undefined) return denied;
  const admitted = await admitTelemetryRateLimits(c, env, signal);
  if (!admitted.ok) return admitted.response;
  const body = await readBoundedBody(c.req.raw, MAX_BROWSER_TELEMETRY_BYTES);
  if (body === null)
    return c.json({ error: 'observability_payload_too_large' }, 413);
  if (body.byteLength === 0)
    return c.json({ error: 'observability_schema_denied' }, 422);
  if (!admitBytes(admitted.buckets, body.byteLength))
    return c.json({ error: 'observability_rate_limited' }, 429);
  const outgoingBody = diagnosticBody(body, signal, env);
  if (outgoingBody === undefined)
    return c.json({ error: 'observability_schema_denied' }, 422);
  return forwardTelemetrySignal({ env, signal, outgoingBody });
}

export function mountBrowserTelemetryIngress(
  shell: Hono<ApiHonoEnv<AuthContext>>,
  env: BrowserTelemetryEnv
): void {
  shell.post('/observability/v1/:signal', (c) => handleTelemetryPost(c, env));
}

export async function ingestBrowserTelemetrySample(input: {
  readonly env: BrowserTelemetryEnv;
  readonly signal: string;
  readonly payload: unknown;
}): Promise<number> {
  const { env, signal, payload } = input;
  if (!isSignal(signal)) return 404;
  if (signalUnavailable(signal, env)) return 503;
  const state = getLimiterState(env);
  const nowMs = env.now();
  const global = reserveGlobalCount(state, nowMs);
  if (global === null) return 429;
  const serialized = JSON.stringify(payload);
  if (serialized === undefined) return 422;
  const encoded = new TextEncoder().encode(serialized);
  if (encoded.byteLength === 0) return 422;
  if (encoded.byteLength > MAX_BROWSER_TELEMETRY_BYTES) return 413;
  if (global.bytes + encoded.byteLength > TELEMETRY_GLOBAL_MAX_BYTES_PER_MINUTE)
    return 429;
  global.bytes += encoded.byteLength;
  const outgoingBody = diagnosticBody(encoded.buffer, signal, env);
  if (outgoingBody === undefined) return 422;
  const response = await forwardTelemetrySignal({ env, signal, outgoingBody });
  return response.status;
}

async function forwardTelemetrySignal(input: {
  readonly env: BrowserTelemetryEnv;
  readonly signal: Signal;
  readonly outgoingBody: ArrayBuffer;
}): Promise<Response> {
  const { env, signal, outgoingBody } = input;
  if (signal === 'metrics' && env.ingestBrowserMetrics !== undefined) {
    const ingested = await env.ingestBrowserMetrics(outgoingBody);
    await ingested.body?.cancel();
    const share = ingested.headers.get(TELEMETRY_SHARE_HEADER);
    return new Response(null, {
      status: ingested.ok ? 200 : ingested.status,
      ...(share === null
        ? {}
        : { headers: { [TELEMETRY_SHARE_HEADER]: share } }),
    });
  }
  const destination = env.telemetryExport;
  if (destination === undefined) return new Response(null, { status: 503 });
  const response = await destination.fetch(destination.urls[signal], {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: outgoingBody,
  });
  await response.body?.cancel();
  return new Response(null, { status: response.status });
}

async function readBoundedBody(
  request: Request,
  maxBytes: number
): Promise<ArrayBuffer | null> {
  const rawLength = request.headers.get('content-length');
  if (rawLength !== null) {
    const declared = Number(rawLength);
    if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes)
      return null;
  }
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

const NATIVE_WEBVIEW_ORIGINS = new Set<string>([
  'https://localhost',
  'capacitor://localhost',
]);

function originDenied(c: IngressContext, env: BrowserTelemetryEnv): boolean {
  const allowed = allowedBrowserOrigins(env);
  if (allowed === null) return false;
  const requestOrigin = c.req.header('origin')?.trim().replace(/\/$/, '');
  if (requestOrigin === undefined || !allowed.has(requestOrigin)) return true;
  if (NATIVE_WEBVIEW_ORIGINS.has(requestOrigin)) return false;
  const fetchSite = c.req.header('sec-fetch-site')?.trim().toLowerCase();
  if (fetchSite !== undefined && fetchSite === 'cross-site') return true;
  return false;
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
