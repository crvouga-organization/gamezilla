import { SeverityNumber } from '@opentelemetry/api-logs';
import type { LogRecordExporter } from '@opentelemetry/sdk-logs';
import type { PushMetricExporter } from '@opentelemetry/sdk-metrics';
import type { HttpClient } from '@platform/http-client-shared/types';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';

const SHARE_KEY = 'share.json';
const SHARE_EXPIRY_MS = 30 * 24 * 60 * 60_000;

type ParseShare = (value: unknown) => number | undefined;

function storedShare(
  text: string | null,
  nowMs: number,
  parse: ParseShare
): number {
  if (text === null) return 1;
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null) return 1;
  const atMs: unknown = Reflect.get(parsed, 'atMs');
  if (typeof atMs !== 'number' || nowMs - atMs >= SHARE_EXPIRY_MS) return 1;
  return parse(Reflect.get(parsed, 'share')) ?? 1;
}

type GateOptions = {
  readonly store: ObjectStore;
  readonly now: () => number;
  readonly roll: number;
  readonly header: string;
  readonly parse: ParseShare;
};

export function createTelemetryShareGate(options: GateOptions) {
  const admitted = readUtf8(options.store, SHARE_KEY)
    .then(
      (text) => options.roll < storedShare(text, options.now(), options.parse)
    )
    .catch(() => true);

  async function remember(response: Response): Promise<void> {
    const share = options.parse(
      response.headers.get(options.header) ?? undefined
    );
    if (share === undefined) return;
    await options.store.put(
      SHARE_KEY,
      new TextEncoder().encode(JSON.stringify({ share, atMs: options.now() })),
      'application/json'
    );
  }

  return {
    http<T extends HttpClient>(http: T): T {
      return {
        ...http,
        fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
          const response = await http.fetch(input, init);
          void remember(response).catch(() => undefined);
          return response;
        },
      };
    },
    metrics(exporter: PushMetricExporter): PushMetricExporter {
      return {
        export: (data, done) =>
          void admitted.then((sends) =>
            sends ? exporter.export(data, done) : done({ code: 0 })
          ),
        forceFlush: () => exporter.forceFlush(),
        shutdown: () => exporter.shutdown(),
      };
    },
    logs(exporter: LogRecordExporter): LogRecordExporter {
      return {
        export: (records, done) =>
          void admitted.then((sends) => {
            const kept = sends
              ? records
              : records.filter(
                  ({ severityNumber }) =>
                    (severityNumber ?? 0) >= SeverityNumber.WARN
                );
            if (kept.length === 0) done({ code: 0 });
            else exporter.export(kept, done);
          }),
        forceFlush: () => exporter.forceFlush(),
        shutdown: () => exporter.shutdown(),
      };
    },
  };
}
