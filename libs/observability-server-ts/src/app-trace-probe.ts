import { serviceName } from '@libs/product-identity-shared-ts/technical-names';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import {
  type ArchiveReadOptions,
  ArchiveTraceStore,
  createArchiveReader,
} from '@pkgs/observability-root-shared-ts/archive-traces';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import type { NarrateSpan } from '@pkgs/observability-root-shared-ts/narrate';
import {
  allOf,
  attributeIs,
  attributeMatches,
  attributeMissing,
  failed,
  named,
  type SpanFilter,
} from '@pkgs/observability-root-shared-ts/span-filter';
import type {
  TimeRange,
  TraceRef,
} from '@pkgs/observability-root-shared-ts/types';

export type AppTraceProbe = {
  readonly traceId: string;
  readonly spanId: string;
};

export async function requestAppTrace(
  http: HttpClient,
  apiOrigin: string,
  probe: AppTraceProbe
): Promise<boolean> {
  const response = await http.fetch(
    `${apiOrigin.replace(/\/$/, '')}/api/health`,
    {
      headers: { traceparent: `00-${probe.traceId}-${probe.spanId}-01` },
    }
  );
  return response.ok;
}

export async function requestDatabaseTrace(
  http: HttpClient,
  apiOrigin: string,
  probe: AppTraceProbe
): Promise<boolean> {
  const response = await http.fetch(
    `${apiOrigin.replace(/\/$/, '')}/api/health/ready`,
    { headers: { traceparent: `00-${probe.traceId}-${probe.spanId}-01` } }
  );
  if (!response.ok) {
    await response.body?.cancel();
    return false;
  }
  const body: unknown = await response.json();
  return (
    typeof body === 'object' &&
    body !== null &&
    'status' in body &&
    body.status === 'pass'
  );
}

export type TraceArchive = Pick<ArchiveReadOptions, 'store' | 'environment'>;

export type AppTraceRead = {
  readonly probe: AppTraceProbe;
  readonly archive: TraceArchive;
  readonly nowMs: number;
};

export const PROBE_LOOKBACK_MS = 30 * 60 * 1000;

function probeSpans(args: AppTraceRead) {
  const traces = new ArchiveTraceStore({
    ...args.archive,
    now: () => args.nowMs,
    lookbackMs: PROBE_LOOKBACK_MS,
  });
  return traces
    .getTrace(args.probe.traceId)
    .then((trace) =>
      (trace?.spans ?? []).filter((span) => span.traceId === args.probe.traceId)
    );
}

export async function readDatabaseOpenMs(
  args: AppTraceRead
): Promise<number | null> {
  const spans = await probeSpans(args);
  if (!spans.some((span) => span.name === 'worker.fetch')) return null;
  const open = spans.find((span) => span.name === 'db.open');
  return open === undefined ? null : open.durationMs;
}

export async function appTraceIsReadable(args: AppTraceRead): Promise<boolean> {
  const spans = await probeSpans(args);
  return spans.some(
    (span) =>
      span.name === 'worker.fetch' &&
      span.attributes[ATTR.SERVICE_NAME] === serviceName('server') &&
      span.attributes[ATTR.HTTP_RESPONSE_STATUS_CODE] === 200
  );
}

export type TrailWindow = {
  readonly nowMs: number;
  readonly lookbackMs: number;
};

function rangeOf(window: TrailWindow): TimeRange {
  return { startMs: window.nowMs - window.lookbackMs, endMs: window.nowMs };
}

const answeredAccountRequest = allOf(
  named('http.server.request'),
  attributeMatches(ATTR.HTTP_ROUTE, /^\/api\/(query|mutations)$/),
  attributeIs(ATTR.HTTP_RESPONSE_STATUS_CODE, 200)
);

const TRAIL_QUESTIONS = {
  drain: named('outbox.drain'),
  failedDrain: allOf(named('outbox.drain'), failed),
  answeredAccountRequest,
  namelessAccountRequest: allOf(
    answeredAccountRequest,
    attributeMissing(ATTR.USER_ID)
  ),
} as const satisfies Record<string, SpanFilter>;

export function trailTraces(
  archive: TraceArchive,
  window: TrailWindow,
  question: keyof typeof TRAIL_QUESTIONS
): Promise<readonly TraceRef[]> {
  return new ArchiveTraceStore({
    ...archive,
    now: () => window.nowMs,
  }).findWhere(rangeOf(window), TRAIL_QUESTIONS[question]);
}

export async function trailSpans(
  archive: TraceArchive,
  window: TrailWindow
): Promise<readonly NarrateSpan[]> {
  const range = rangeOf(window);
  const { spans } = await createArchiveReader(
    { ...archive, now: () => window.nowMs },
    'traces'
  ).read(range);
  return spans.filter(
    (span) =>
      span.startTimeMs >= range.startMs && span.startTimeMs <= range.endMs
  );
}

export function spanEnvironment(span: NarrateSpan): string | undefined {
  const value = span.attributes[ATTR.DEPLOYMENT_ENVIRONMENT_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function spanSource(span: NarrateSpan) {
  return {
    traceId: span.traceId,
    service: span.attributes[ATTR.SERVICE_NAME],
    operation: span.name,
    version: span.attributes[ATTR.SERVICE_VERSION],
    instance: span.attributes[ATTR.SERVICE_INSTANCE_ID],
  };
}
