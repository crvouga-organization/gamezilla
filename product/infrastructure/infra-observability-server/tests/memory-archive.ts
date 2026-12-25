import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';
import type { ArchiveReadOptions } from '@platform/observability-cli-shared/archive-traces';

type Store = ArchiveReadOptions['store'];

export function memoryStore(): Store & { readonly listed: string[] } {
  const values = new Map<string, Uint8Array<ArrayBuffer>>();
  const listed: string[] = [];
  const store: Store & { readonly listed: string[] } = {
    listed,
    async get(key) {
      const bytes = values.get(key);
      if (bytes === undefined) return null;
      return {
        body: new Blob([bytes]).stream(),
        contentType: 'application/json',
        size: bytes.byteLength,
      };
    },
    async put(key, bytes) {
      values.set(key, new Uint8Array(bytes));
    },
    async head(key) {
      return values.has(key);
    },
    async delete(key) {
      values.delete(key);
    },
    async deleteMany(keys) {
      for (const key of keys) values.delete(key);
    },
    async getUri() {
      return null;
    },
    async listKeys(prefix = '') {
      listed.push(prefix);
      return [...values.keys()].filter((key) => key.startsWith(prefix)).sort();
    },
    withPrefix() {
      return store;
    },
  };
  return store;
}

export function attribute(key: string, value: string | number) {
  return {
    key,
    value:
      typeof value === 'number'
        ? { intValue: String(value) }
        : { stringValue: value },
  };
}

export type ArchivedSpan = {
  readonly traceId: string;
  readonly spanId: string;
  readonly name: string;
  readonly atMs: number;
  readonly durationMs?: number;
  readonly error?: boolean;
  readonly attributes?: readonly ReturnType<typeof attribute>[];
};

export async function archiveSpans(
  store: Store,
  input: {
    readonly environment: string;
    readonly resource: readonly ReturnType<typeof attribute>[];
    readonly spans: readonly ArchivedSpan[];
    readonly atMs: number;
    readonly id: string;
  }
): Promise<void> {
  const document = {
    resourceSpans: [
      {
        resource: { attributes: input.resource },
        scopeSpans: [
          {
            spans: input.spans.map((span) => ({
              traceId: span.traceId,
              spanId: span.spanId,
              name: span.name,
              startTimeUnixNano: `${String(span.atMs)}000000`,
              endTimeUnixNano: `${String(span.atMs + (span.durationMs ?? 1))}000000`,
              status: span.error === true ? { code: 2 } : { code: 1 },
              attributes: span.attributes ?? [],
            })),
          },
        ],
      },
    ],
  };
  await writeTelemetryDocument(store, {
    environment: input.environment,
    signal: 'traces',
    atMs: input.atMs,
    id: input.id,
    body: new TextEncoder().encode(JSON.stringify(document)),
  });
}
