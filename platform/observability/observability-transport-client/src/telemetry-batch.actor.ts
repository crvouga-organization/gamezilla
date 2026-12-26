import { createTraceState, type SpanContext } from '@opentelemetry/api';
import {
  JsonLogsSerializer,
  JsonMetricsSerializer,
  JsonTraceSerializer,
} from '@opentelemetry/otlp-transformer';
import {
  type Resource,
  resourceFromAttributes,
} from '@opentelemetry/resources';
import { actorEntry } from '@platform/actor-shared/actor';
import { type TelemetryBatch, telemetryBatch } from './telemetry-snapshot';

type Snapshot = Pick<Resource, 'attributes' | 'schemaUrl'>;
function restoreResources() {
  const known = new Map<Snapshot, Resource>();
  return (source: Snapshot) => {
    const previous = known.get(source);
    if (previous) return previous;
    const { attributes, schemaUrl } = source;
    const resource = resourceFromAttributes(
      attributes,
      schemaUrl === undefined ? {} : { schemaUrl }
    );
    known.set(source, resource);
    return resource;
  };
}

function restoreContext({
  state,
  ...ids
}: Omit<SpanContext, 'traceState'> & {
  state: string | undefined;
}): SpanContext {
  return state === undefined
    ? ids
    : { ...ids, traceState: createTraceState(state) };
}

function serialize(batch: TelemetryBatch) {
  const resource = restoreResources();
  switch (batch.signal) {
    case 'metrics':
      return JsonMetricsSerializer.serializeRequest({
        resource: resource(batch.resource),
        scopeMetrics: batch.scopeMetrics,
      });
    case 'logs':
      return JsonLogsSerializer.serializeRequest(
        batch.records.map((record) => ({
          ...record,
          resource: resource(record.resource),
        }))
      );
    case 'traces':
      return JsonTraceSerializer.serializeRequest(
        batch.records.map(({ context, links, ...span }) => ({
          ...span,
          resource: resource(span.resource),
          spanContext: () => restoreContext(context),
          links: links.map((link) => ({
            ...link,
            context: restoreContext(link.context),
          })),
        }))
      );
  }
}

export default actorEntry<TelemetryBatch, ArrayBuffer, never>({
  ...telemetryBatch,
  transferOutput: (body) => [body],
  create: () => (batch) => {
    const bytes = serialize(batch);
    if (!bytes) throw new Error('OTLP serialization failed');
    return bytes.buffer instanceof ArrayBuffer &&
      bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.slice().buffer;
  },
});
