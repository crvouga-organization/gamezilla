import { JsonMetricsSerializer } from '@opentelemetry/otlp-transformer';
import type { ResourceMetrics } from '@opentelemetry/sdk-metrics';
import type { Timers } from '@platform/clock-shared/types';
import { HttpOtlpExporter } from './http-otlp-exporter';
import type { OtlpTransport } from './otlp-request';

export function acknowledgedMetricExporter(
  url: string,
  http: OtlpTransport<ResourceMetrics>,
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
