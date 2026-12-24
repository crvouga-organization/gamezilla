import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { writeTelemetryDocument } from '@pkgs/observability-archive-shared-ts/telemetry-archive';
import { NdjsonTraceStore } from '@pkgs/observability-root-shared-ts/ndjson';

export type FixtureSpan = {
  readonly atMs: number;
  readonly attributes?: Readonly<Record<string, string | number>>;
  readonly durationMs?: number;
  readonly events?: readonly {
    readonly attributes?: Readonly<Record<string, string>>;
    readonly name: string;
  }[];
  readonly name: string;
  readonly parent?: string;
  readonly spanId?: string;
  readonly status?: 'error' | 'ok';
  readonly statusMessage?: string;
  readonly trace: number;
};

export function traceIdOf(trace: number): string {
  return trace.toString(16).padStart(32, '0');
}

function generatedSpanIds(): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return counter.toString(16).padStart(16, '0');
  };
}

function line(span: FixtureSpan, generatedSpanId: string): string {
  return JSON.stringify({
    timestamp: new Date(span.atMs).toISOString(),
    traceId: traceIdOf(span.trace),
    spanId: span.spanId ?? generatedSpanId,
    ...(span.parent === undefined ? {} : { parentSpanId: span.parent }),
    name: span.name,
    durationMs: span.durationMs ?? 5,
    status: span.status ?? 'ok',
    ...(span.statusMessage === undefined
      ? {}
      : { statusMessage: span.statusMessage }),
    attributes: span.attributes ?? {},
    events: (span.events ?? []).map((event) => ({
      name: event.name,
      timestamp: new Date(span.atMs).toISOString(),
      attributes: event.attributes ?? {},
    })),
  });
}

export function objectStoreOf(text: string): ObjectStore {
  const bytes = new TextEncoder().encode(text);
  return {
    async get() {
      return {
        body: new Blob([bytes]).stream(),
        contentType: 'application/x-ndjson',
        size: bytes.byteLength,
      };
    },
    async put() {},
    async head() {
      return true;
    },
    async delete() {},
    async deleteMany() {},
    async getUri() {
      return null;
    },
    async listKeys() {
      return ['spans.ndjson'];
    },
    withPrefix() {
      return this;
    },
  };
}

export function storeOf(spans: readonly FixtureSpan[]): NdjsonTraceStore {
  const nextSpanId = generatedSpanIds();
  return new NdjsonTraceStore(
    objectStoreOf(spans.map((span) => line(span, nextSpanId())).join('\n')),
    'fixture'
  );
}

type OtlpValue =
  | { readonly stringValue: string }
  | { readonly intValue: string };

function otlpAttributes(
  attributes: Readonly<Record<string, string | number>> | undefined
): { readonly key: string; readonly value: OtlpValue }[] {
  return Object.entries(attributes ?? {}).map(([key, value]) => ({
    key,
    value:
      typeof value === 'number'
        ? { intValue: String(value) }
        : { stringValue: value },
  }));
}

function nanos(ms: number): string {
  return `${String(Math.round(ms))}000000`;
}

export function otlpSpan(span: FixtureSpan, spanId: string) {
  return {
    traceId: traceIdOf(span.trace),
    spanId: span.spanId ?? spanId,
    ...(span.parent === undefined ? {} : { parentSpanId: span.parent }),
    name: span.name,
    startTimeUnixNano: nanos(span.atMs),
    endTimeUnixNano: nanos(span.atMs + (span.durationMs ?? 5)),
    status:
      span.status === 'error'
        ? { code: 2, message: span.statusMessage ?? 'failed' }
        : { code: 1 },
    attributes: otlpAttributes(span.attributes),
    events: (span.events ?? []).map((event) => ({
      name: event.name,
      timeUnixNano: nanos(span.atMs),
      attributes: otlpAttributes(event.attributes),
    })),
  };
}

export function otlpDocumentOf(
  spans: readonly FixtureSpan[],
  resource: Readonly<Record<string, string>> = {}
) {
  const nextSpanId = generatedSpanIds();
  return {
    resourceSpans: [
      {
        resource: { attributes: otlpAttributes(resource) },
        scopeSpans: [
          { spans: spans.map((span) => otlpSpan(span, nextSpanId())) },
        ],
      },
    ],
  };
}

export async function archiveOf(
  spans: readonly FixtureSpan[],
  options: {
    readonly environment: string;
    readonly exportLagMs?: number;
    readonly store?: ObjectStore;
  }
): Promise<ObjectStore> {
  const store = options.store ?? new ObjectStoreImplInMemory();
  const nextSpanId = generatedSpanIds();
  for (const [index, span] of spans.entries()) {
    const document = otlpDocumentOf([
      { ...span, spanId: span.spanId ?? nextSpanId() },
    ]);
    await writeTelemetryDocument(store, {
      environment: options.environment,
      signal: 'traces',
      atMs: span.atMs + (options.exportLagMs ?? 1_000),
      id: `fixture-${String(index)}`,
      body: new TextEncoder().encode(JSON.stringify(document)),
    });
  }
  return store;
}
