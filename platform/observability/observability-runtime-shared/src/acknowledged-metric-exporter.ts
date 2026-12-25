import { JsonMetricsSerializer } from '@opentelemetry/otlp-transformer';
import type { Timers } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import { HttpOtlpExporter } from './http-otlp-exporter';

export function acknowledgedMetricExporter(
  url: string,
  http: HttpClient,
  timers: Timers,
  headers: Readonly<Record<string, string>> = {}
) {
  return new HttpOtlpExporter(
    {
      url,
      headers,
      serializer: JsonMetricsSerializer,
      rejected: (response) =>
        Number(response.partialSuccess?.rejectedDataPoints ?? 0),
    },
    http,
    timers
  );
}
