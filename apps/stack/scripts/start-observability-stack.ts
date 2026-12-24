// @io-wall-ok clock network filesystem

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { plannedPort, reservePort } from './free-port';

const MAX_OTLP_BODY_BYTES = 5 * 1024 * 1024;

export type ObservabilityStack = {
  readonly endpoint: string;
  readonly traceDir: string;
  stop(): Promise<void>;
};

export type ObservabilityPorts = {
  readonly collector: number;
};

const SIGNAL_FILES = {
  '/v1/traces': { file: 'spans.ndjson', field: 'resourceSpans' },
  '/v1/logs': { file: 'logs.ndjson', field: 'resourceLogs' },
  '/v1/metrics': { file: 'metrics.ndjson', field: 'resourceMetrics' },
} as const;

function corsHeaders(): HeadersInit {
  return {
    'access-control-allow-headers': 'content-type,traceparent,tracestate',
    'access-control-allow-methods': 'POST,OPTIONS',
    'access-control-allow-origin': '*',
  };
}

type SignalPath = keyof typeof SIGNAL_FILES;

function isSignalPath(pathname: string): pathname is SignalPath {
  return Object.hasOwn(SIGNAL_FILES, pathname);
}

function signalFor(pathname: string) {
  return isSignalPath(pathname) ? SIGNAL_FILES[pathname] : null;
}

function isSignalDocument(
  value: unknown,
  field: string
): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray(Reflect.get(value, field))
  );
}

function parseOtlpJson(
  text: string
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

async function handleOtlpRequest(
  request: Request,
  dataDir: string
): Promise<Response> {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: corsHeaders() });
  const url = new URL(request.url);
  const signal = signalFor(url.pathname);
  if (request.method !== 'POST' || signal === null)
    return new Response('not found', { status: 404 });
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json'))
    return new Response('OTLP/HTTP JSON required', { status: 415 });
  const text = await request.text();
  const parsed = parseOtlpJson(text);
  if (!parsed.ok) return new Response('invalid OTLP JSON', { status: 400 });
  if (!isSignalDocument(parsed.value, signal.field))
    return new Response(`${signal.field} required`, { status: 400 });
  appendFileSync(
    join(dataDir, signal.file),
    `${JSON.stringify(parsed.value)}\n`,
    'utf8'
  );
  return new Response(null, { status: 200, headers: corsHeaders() });
}

function writeTraceSource(dataDir: string, instanceId: string): void {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(
    join(dataDir, 'trace-source.json'),
    JSON.stringify({
      instanceId,
      startedAtMs: Date.now(),
      observabilityTraceDir: dataDir,
    })
  );
}

export async function startObservabilityStack(args: {
  readonly instanceId: string;
  readonly dataDir: string;
  readonly ports?: ObservabilityPorts | undefined;
}): Promise<ObservabilityStack> {
  const { dataDir } = args;
  writeTraceSource(dataDir, args.instanceId);
  const reservation =
    args.ports === undefined
      ? reservePort()
      : plannedPort(args.ports.collector);
  await reservation.release();
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: reservation.port,
    maxRequestBodySize: MAX_OTLP_BODY_BYTES,
    fetch: (request) => handleOtlpRequest(request, dataDir),
  });
  return {
    endpoint: server.url.origin,
    traceDir: dataDir,
    async stop() {
      await server.stop(true);
    },
  };
}
