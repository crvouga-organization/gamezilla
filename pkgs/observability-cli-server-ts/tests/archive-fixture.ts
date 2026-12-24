import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { writeTelemetryDocument } from '@pkgs/observability-archive-shared-ts/telemetry-archive';
import { ArchiveTraceStore } from '@pkgs/observability-cli-shared-ts/archive-traces';

export function attribute(key: string, value: string) {
  return { key, value: { stringValue: value } };
}

export type OtlpSpan = {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly startTimeUnixNano: string;
  readonly endTimeUnixNano: string;
  readonly status?: { readonly code: number };
  readonly attributes: readonly ReturnType<typeof attribute>[];
};

export function otlpSpan(args: {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly error?: boolean;
  readonly statusMessage?: string;
  readonly attributes?: ReturnType<typeof attribute>[];
}): OtlpSpan {
  return {
    traceId: args.traceId,
    spanId: args.spanId.padStart(16, '0'),
    ...(args.parentSpanId === undefined
      ? {}
      : { parentSpanId: args.parentSpanId.padStart(16, '0') }),
    name: args.name,
    startTimeUnixNano: `${String(args.startMs)}000000`,
    endTimeUnixNano: `${String(args.endMs)}000000`,
    ...(args.error === true
      ? {
          status: {
            code: 2,
            ...(args.statusMessage === undefined
              ? {}
              : { message: args.statusMessage }),
          },
        }
      : {}),
    attributes: args.attributes ?? [],
  };
}

export async function archiveTraces(
  spans: readonly OtlpSpan[],
  nowMs: number
): Promise<ArchiveTraceStore> {
  const store = new ObjectStoreImplInMemory();
  await writeTelemetryDocument(store, {
    environment: 'prd',
    signal: 'traces',
    atMs: nowMs - 1_000,
    id: 'diagnostics',
    body: new TextEncoder().encode(
      JSON.stringify({
        resourceSpans: [
          {
            resource: {
              attributes: [attribute('deployment.environment.name', 'prd')],
            },
            scopeSpans: [{ spans }],
          },
        ],
      })
    ),
  });
  return new ArchiveTraceStore({
    store,
    environment: 'prd',
    now: () => nowMs,
  });
}
