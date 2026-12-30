import type { ObjectStore } from '@platform/object-store-shared/interface';
import {
  createOtlpArchiveHttp,
  OTLP_ARCHIVE_URLS,
} from '@platform/observability-archive-shared/otlp-archive-sink';
import { HOUR_MS } from '@platform/observability-archive-shared/telemetry-archive-keys';

export const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
export const MIN = 60_000;
export const ENV = 'production';

export function attr(key: string, value: string) {
  return { key, value: { stringValue: value } };
}

export function nanos(ms: number): string {
  return `${String(ms)}000000`;
}

export function counterDoc(
  name: string,
  atMs: number,
  value: number,
  options: {
    readonly startMs?: number;
    readonly delta?: boolean;
    readonly outcome?: string;
  } = {}
) {
  return {
    resourceMetrics: [
      {
        resource: { attributes: [attr('deployment.environment.name', ENV)] },
        scopeMetrics: [
          {
            metrics: [
              {
                name,
                sum: {
                  isMonotonic: true,
                  aggregationTemporality: options.delta === true ? 1 : 2,
                  dataPoints: [
                    {
                      attributes: [
                        attr('app.outcome', options.outcome ?? 'good'),
                      ],
                      startTimeUnixNano: nanos(options.startMs ?? T0 - HOUR_MS),
                      timeUnixNano: nanos(atMs),
                      asInt: String(value),
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

export function createArchiveWriter(store: ObjectStore) {
  let n = 0;
  return async (atMs: number, document: unknown) => {
    const sink = createOtlpArchiveHttp({
      store,
      environment: ENV,
      now: () => atMs,
      id: () => `id${String(++n)}`,
    });
    await sink.fetch(OTLP_ARCHIVE_URLS.metrics, {
      method: 'POST',
      body: JSON.stringify(document),
    });
  };
}
