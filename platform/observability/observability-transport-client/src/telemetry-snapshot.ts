import type { SpanContext } from '@opentelemetry/api';
import type { Resource } from '@opentelemetry/resources';
import type { ReadableLogRecord } from '@opentelemetry/sdk-logs';
import type { ResourceMetrics } from '@opentelemetry/sdk-metrics';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';

// The SDK groups by resource identity. Keep shared references within a batch,
// without cloning the provider, async detectors or span processor graph.
function resources() {
  const known = new Map<Resource, Pick<Resource, 'attributes' | 'schemaUrl'>>();
  return (resource: Resource) => {
    const previous = known.get(resource);
    if (previous) return previous;
    const { attributes, schemaUrl } = resource;
    const snapshot =
      schemaUrl === undefined ? { attributes } : { attributes, schemaUrl };
    known.set(resource, snapshot);
    return snapshot;
  };
}

function identifiers({ traceId, spanId, traceFlags, isRemote }: SpanContext) {
  return {
    traceId,
    spanId,
    traceFlags,
    ...(isRemote === undefined ? {} : { isRemote }),
  };
}

function spanContext(context: SpanContext) {
  return { ...identifiers(context), state: context.traceState?.serialize() };
}

export function traceBatch(spans: ReadableSpan[]) {
  const resource = resources();
  return {
    signal: 'traces' as const,
    records: spans.map((span) => ({
      context: spanContext(span.spanContext()),
      ...(span.parentSpanContext === undefined
        ? {}
        : { parentSpanContext: identifiers(span.parentSpanContext) }),
      name: span.name,
      kind: span.kind,
      startTime: span.startTime,
      endTime: span.endTime,
      duration: span.duration,
      ended: span.ended,
      status: span.status,
      attributes: span.attributes,
      links: span.links.map((link) => ({
        ...link,
        context: spanContext(link.context),
      })),
      events: span.events,
      resource: resource(span.resource),
      instrumentationScope: span.instrumentationScope,
      droppedAttributesCount: span.droppedAttributesCount,
      droppedEventsCount: span.droppedEventsCount,
      droppedLinksCount: span.droppedLinksCount,
    })),
  };
}

export function logBatch(records: ReadableLogRecord[]) {
  const resource = resources();
  return {
    signal: 'logs' as const,
    records: records.map(({ spanContext, resource: source, ...record }) => ({
      ...record,
      resource: resource(source),
      ...(spanContext === undefined
        ? {}
        : { spanContext: identifiers(spanContext) }),
    })),
  };
}

export function metricBatch(metrics: ResourceMetrics) {
  return {
    signal: 'metrics' as const,
    resource: resources()(metrics.resource),
    scopeMetrics: metrics.scopeMetrics,
  };
}

export type TelemetryBatch = ReturnType<
  typeof traceBatch | typeof logBatch | typeof metricBatch
>;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBatch(value: unknown): value is TelemetryBatch {
  if (!record(value)) return false;
  const { signal, resource, scopeMetrics, records } = value;
  if (signal === 'metrics')
    return (
      record(resource) &&
      record(resource['attributes']) &&
      Array.isArray(scopeMetrics) &&
      scopeMetrics.every(
        (item: unknown) =>
          record(item) &&
          record(item['scope']) &&
          Array.isArray(item['metrics'])
      )
    );
  return (
    (signal === 'traces' || signal === 'logs') &&
    Array.isArray(records) &&
    records.every(
      (item: unknown) =>
        record(item) &&
        record(item['resource']) &&
        record(item['instrumentationScope']) &&
        record(item['attributes']) &&
        (signal === 'logs'
          ? Array.isArray(item['hrTime'])
          : record(item['context']))
    )
  );
}

export const telemetryBatch = {
  name: 'telemetry-batch',
  input: isBatch,
  output: (value: unknown): value is ArrayBuffer =>
    value instanceof ArrayBuffer && value.byteLength > 0,
};
