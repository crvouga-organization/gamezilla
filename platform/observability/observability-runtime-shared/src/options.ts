import type { ContextManager } from '@opentelemetry/api';
import type { LogRecordExporter } from '@opentelemetry/sdk-logs';
import type { PushMetricExporter } from '@opentelemetry/sdk-metrics';
import type {
  IdGenerator,
  Sampler,
  SpanExporter,
  SpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import type { Attributes } from '@platform/observability-shared/attributes';
import type { TelemetryEnvironment } from '@platform/observability-shared/deployment-environment';
import type { EventContract } from '@platform/observability-shared/event-contract';
import type { ExperienceOsFamily } from '@platform/observability-shared/experience-metrics';
import type { IdentitySource } from '@platform/observability-shared/identity';
import type {
  MeasurementTimers,
  SyncCohort,
} from '@platform/observability-shared/metric-contract';
import type { AttributeRedactor } from '@platform/observability-shared/redaction';

export type TelemetryOptions = {
  readonly monotonicNow?: () => number;
  readonly performanceTimers?: MeasurementTimers;
  readonly syncCohort?: () => SyncCohort;
  readonly deviceOs?: ExperienceOsFamily;
  readonly serviceName: string;
  readonly serviceVersion: string;
  readonly environment: TelemetryEnvironment;
  readonly buildSha: string;
  readonly instanceId?: string;
  readonly exporter?: SpanExporter;
  readonly otlpUrl?: string;
  readonly otlpHeaders?: Record<string, string>;
  readonly identity?: IdentitySource;
  readonly redact?: AttributeRedactor;
  readonly resourceAttributes?: Attributes;
  readonly spanProcessors?: readonly SpanProcessor[];
  readonly sampler?: Sampler;
  readonly traceSampleRatio?: number;
  readonly keepFailedTraces?: boolean;
  readonly alwaysSampledRoots?: readonly string[];
  readonly idGenerator?: IdGenerator;
  readonly contextManager?: ContextManager;
  readonly registerGlobal?: boolean;
  readonly logsUrl?: string;
  readonly metricsUrl?: string;
  readonly logExporter?: LogRecordExporter;
  readonly metricExporter?: PushMetricExporter;
  readonly eventContracts?: readonly EventContract[];
};

export type TelemetryRuntime = {
  readonly forceFlush: () => Promise<void>;
  readonly shutdown: () => Promise<void>;
};
