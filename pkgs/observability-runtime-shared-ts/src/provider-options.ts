import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  AlwaysOnSampler,
  BatchSpanProcessor,
  ParentBasedSampler,
  type Sampler,
  SamplingDecision,
  type SpanExporter,
  type SpanProcessor,
  TraceIdRatioBasedSampler,
  type TracerConfig,
} from '@opentelemetry/sdk-trace-base';

import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import { installLogEventBridge } from '@pkgs/observability-root-shared-ts/log';
import {
  allowlistedAttributes,
  createAllowlistRedactor,
} from '@pkgs/observability-root-shared-ts/redaction';
import { FlushSpanProcessor } from './flush-span-processor';
import { IdentitySpanProcessor } from './identity-span-processor';
import type { TelemetryOptions } from './options';
import { RedactingSpanProcessor } from './redacting-span-processor';

export function createProviderConfig(
  options: TelemetryOptions,
  exportMode: 'batch' | 'flush'
): TracerConfig {
  if (options.registerGlobal !== false) installLogEventBridge();
  const processors = spanProcessors(options, exportMode);
  return {
    ...(options.idGenerator === undefined
      ? {}
      : { idGenerator: options.idGenerator }),
    sampler: resolveSampler(options),
    resource: traceResource(options),
    spanProcessors: processors,
  };
}

function resolveSampler(options: TelemetryOptions): Sampler {
  if (options.sampler !== undefined) return options.sampler;
  const ratio = options.traceSampleRatio ?? 1;
  if (ratio >= 1) return new AlwaysOnSampler();
  const sampler = new ParentBasedSampler({
    root: rootSampler(ratio, new Set(options.alwaysSampledRoots ?? [])),
  });
  return options.keepFailedTraces === true
    ? recordingUnsampled(sampler)
    : sampler;
}

function recordingUnsampled(sampler: Sampler): Sampler {
  return {
    shouldSample: (...args) => {
      const result = sampler.shouldSample(...args);
      return result.decision === SamplingDecision.NOT_RECORD
        ? { ...result, decision: SamplingDecision.RECORD }
        : result;
    },
    toString: () => `RecordingUnsampled{${sampler.toString()}}`,
  };
}

function rootSampler(ratio: number, always: ReadonlySet<string>): Sampler {
  const sampled = new TraceIdRatioBasedSampler(Math.max(0, ratio));
  if (always.size === 0) return sampled;
  const kept = new AlwaysOnSampler();
  return {
    shouldSample: (context, traceId, spanName) =>
      always.has(spanName)
        ? kept.shouldSample()
        : sampled.shouldSample(context, traceId),
    toString: () => `RootSampler{${String(ratio)}}`,
  };
}

function spanProcessors(
  options: TelemetryOptions,
  exportMode: 'batch' | 'flush'
): SpanProcessor[] {
  const processors: SpanProcessor[] = [
    new IdentitySpanProcessor(options.identity),
  ];
  processors.push(...(options.spanProcessors ?? []));
  processors.push(
    new RedactingSpanProcessor(options.redact ?? createAllowlistRedactor())
  );
  processors.push(exportProcessor(options, exportMode));
  return processors;
}

function exportProcessor(
  options: TelemetryOptions,
  exportMode: 'batch' | 'flush'
): SpanProcessor {
  const exporter = traceExporter(options);
  return exportMode === 'flush'
    ? new FlushSpanProcessor(exporter)
    : new BatchSpanProcessor(exporter);
}

function traceExporter(options: TelemetryOptions): SpanExporter {
  return (
    options.exporter ??
    new OTLPTraceExporter({
      ...(options.otlpUrl === undefined ? {} : { url: options.otlpUrl }),
      ...(options.otlpHeaders === undefined
        ? {}
        : { headers: options.otlpHeaders }),
    })
  );
}

function traceResource(options: TelemetryOptions) {
  return resourceFromAttributes({
    ...(options.instanceId === undefined
      ? {}
      : { [ATTR.SERVICE_INSTANCE_ID]: options.instanceId }),
    ...allowlistedAttributes(options.resourceAttributes ?? {}),
    [ATTR.SERVICE_NAME]: options.serviceName,
    [ATTR.SERVICE_VERSION]: options.serviceVersion,
    [ATTR.DEPLOYMENT_ENVIRONMENT_NAME]: options.environment,
    [ATTR.APP_BUILD_SHA]: options.buildSha,
  });
}
