import { context, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import type { Timers } from '@platform/clock-shared/types';
import { monotonicClock, wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import type { HttpClient } from '@platform/http-client-shared/types';
import { createLogger } from '@platform/logger-shared/logger';
import { createBatchedArchiveHttp } from '@platform/observability-archive-shared/batched-archive-http';
import {
  createOtlpArchiveHttp,
  OTLP_ARCHIVE_URLS,
} from '@platform/observability-archive-shared/otlp-archive-sink';
import { createBusinessEventDelivery } from '@platform/observability-server/event-delivery';
import {
  createAggregateMetricExporter,
  flushMetricsAggregateTarget,
  METRICS_AGGREGATE_NAME,
  METRICS_PAGE_INGEST_PATH,
  sendMetricsAggregateRequest,
} from '@platform/observability-server/metrics-aggregate-handler';
import { observedWaitUntil } from '@platform/observability-server/observe-background-work';
import {
  createWorkerMetrics,
  createWorkerTelemetry,
  extractRequestContext,
} from '@platform/observability-server/worker-worker';
import { ATTR } from '@platform/observability-shared/attributes';
import { deploymentTelemetryEnvironment } from '@platform/observability-shared/deployment-environment';
import { createMetric } from '@platform/observability-shared/metric-contract';
import { OUTBOX_DRAIN_RUNS_METRIC } from '@platform/observability-shared/outbox-metrics';
import {
  PIPELINE_HEARTBEAT_METRIC,
  pipelineHeartbeatContract,
} from '@platform/observability-shared/pipeline-metrics';
import { withSpan } from '@platform/observability-shared/span';
import type { ApiWorkerEnv, RoomNamespace } from '@product/app-root-shared/env';
import type { ExecutionContext } from '@product/app-root-shared/worker-handler';
import { SERVER_SERVICE_NAME } from '@product/infra-observability-shared/service-names';
import { createCoalescedFlush } from './coalesced-flush';
import { createOnceCell } from './once-cell';
import {
  deployedMetricsAggregate,
  deployedTelemetryArchive,
  flushesTogether,
  isDeployed,
  localOtlpUrls,
  type OtlpUrls,
  observabilityOff,
  ROOM_SERVICE_NAME,
  type TelemetrySinkEnv,
  telemetryIsDisabled,
  traceSampleRatioForEnv,
} from './telemetry-config';

export type DbOpenObserver = <T>(work: () => Promise<T>) => Promise<T>;

export type TraceFetchArgs = {
  readonly request: Request;
  readonly ctx: ExecutionContext;
  readonly codeFilePath: string;
  readonly run: (
    ctx: ExecutionContext,
    observeDbOpen: DbOpenObserver
  ) => Promise<Response>;
};

export type WorkerTelemetryRuntime = {
  readonly forceFlush: () => Promise<void>;
  readonly flushWith: (waitUntil: (promise: Promise<unknown>) => void) => void;
  readonly traceFetch?: (args: TraceFetchArgs) => Promise<Response>;
};

export type TelemetrySink = {
  readonly urls: OtlpUrls;
  readonly http: HttpClient;
};

export function telemetrySink(
  env: TelemetrySinkEnv & Pick<ApiWorkerEnv, 'PUBSUB_HUB'>,
  http: HttpClient,
  createId: () => string
): TelemetrySink | undefined {
  if (observabilityOff(env)) return undefined;
  if (!isDeployed(env)) {
    const urls = localOtlpUrls(env.OTEL_EXPORTER_OTLP_ENDPOINT);
    return urls === undefined ? undefined : { urls, http };
  }
  const store = deployedTelemetryArchive(env, http);
  if (store === null) return undefined;
  const archive = createOtlpArchiveHttp({
    store,
    environment: deploymentTelemetryEnvironment(env.DEPLOYMENT_ENVIRONMENT),
    now: wallClock.now,
    id: createId,
    fallback: http,
  });
  const aggregate = deployedMetricsAggregate(env);
  return {
    urls: OTLP_ARCHIVE_URLS,
    http:
      aggregate === undefined
        ? archive
        : createBatchedArchiveHttp({
            batcher: aggregateFetcher(aggregate),
            archive,
          }),
  };
}

const workerTelemetryCell = createOnceCell<WorkerTelemetryRuntime>();
const roomTelemetryCell =
  createOnceCell<Pick<WorkerTelemetryRuntime, 'flushWith'>>();

type RoomTelemetryEnv = TelemetrySinkEnv &
  Pick<ApiWorkerEnv, 'BUILD_SHA' | 'PUBSUB_HUB'>;

const SCHEDULED_ROUND_SPAN = 'outbox.drain';

const METRIC_DATA_FIELDS = [
  'sum',
  'gauge',
  'histogram',
  'exponentialHistogram',
  'summary',
] as const;

function readArrayField(
  value: unknown,
  field: string
): readonly unknown[] | null {
  if (typeof value !== 'object' || value === null || !(field in value)) {
    return null;
  }
  const candidate: unknown = Reflect.get(value, field);
  return Array.isArray(candidate) ? candidate : null;
}

function hasRecordDataPoints(metric: unknown): boolean {
  if (typeof metric !== 'object' || metric === null) return false;
  for (const field of METRIC_DATA_FIELDS) {
    if (!(field in metric)) continue;
    const points = readArrayField(Reflect.get(metric, field), 'dataPoints');
    if (points !== null && points.length > 0) return true;
  }
  return false;
}

function hasScopeMetricPoints(scopeMetric: unknown): boolean {
  const metrics = readArrayField(scopeMetric, 'metrics');
  return metrics !== null && metrics.some(hasRecordDataPoints);
}

function hasResourceMetricPoints(resourceMetric: unknown): boolean {
  const scopes = readArrayField(resourceMetric, 'scopeMetrics');
  return scopes !== null && scopes.some(hasScopeMetricPoints);
}

function hasOtlpMetricPoints(payload: ArrayBuffer): boolean {
  if (payload.byteLength === 0) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return true;
  }
  const resources = readArrayField(parsed, 'resourceMetrics');
  if (resources === null) return true;
  return resources.some(hasResourceMetricPoints);
}

export function ensureRoomTelemetry(
  env: RoomTelemetryEnv,
  createId: () => string,
  http: HttpClient
): Pick<WorkerTelemetryRuntime, 'flushWith'> {
  return roomTelemetryCell.get(() => buildRoomTelemetry(env, createId, http));
}

function buildRoomTelemetry(
  env: RoomTelemetryEnv,
  createId: () => string,
  http: HttpClient
): Pick<WorkerTelemetryRuntime, 'flushWith'> {
  const sink = telemetrySink(env, http, createId);
  if (sink === undefined) return { flushWith: () => undefined };
  const buildSha = env.BUILD_SHA?.trim() || 'development';
  const runtime = createWorkerTelemetry({
    monotonicNow: monotonicClock.now,
    performanceTimers: wallTimers,
    syncCohort: () => 'server',
    http: sink.http,
    timers: wallTimers,
    instanceId: createId(),
    serviceName: ROOM_SERVICE_NAME,
    serviceVersion: buildSha,
    environment: deploymentTelemetryEnvironment(env.DEPLOYMENT_ENVIRONMENT),
    buildSha,
    traceSampleRatio: traceSampleRatioForEnv(env),
    keepFailedTraces: true,
    otlpUrl: sink.urls.traces,
    logsUrl: sink.urls.logs,
    ...metricOptions(env, sink),
  });
  return {
    flushWith: flushesTogether(env)
      ? createCoalescedFlush({
          forceFlush: runtime.forceFlush,
          now: wallClock.now,
          timers: wallTimers,
        })
      : runtime.flushWith,
  };
}

function aggregateFetcher(aggregate: RoomNamespace) {
  return (req: Request) =>
    aggregate
      .get(aggregate.idFromName(METRICS_AGGREGATE_NAME), {
        locationHint: 'enam',
      })
      .fetch(req);
}

function metricOptions(env: RoomTelemetryEnv, sink: TelemetrySink) {
  const aggregate = deployedMetricsAggregate(env);
  if (aggregate !== undefined)
    return {
      metricExporter: createAggregateMetricExporter(
        aggregateFetcher(aggregate)
      ),
    };
  return isDeployed(env) ? {} : { metricsUrl: sink.urls.metrics };
}

function sinkOptions(sink: TelemetrySink | undefined) {
  return sink === undefined
    ? {}
    : { otlpUrl: sink.urls.traces, logsUrl: sink.urls.logs };
}

function trailRecordOptions(env: ApiWorkerEnv) {
  if (!isDeployed(env)) return {};
  const trail = createLogger({
    name: 'trail',
    level: 'info',
    now: wallClock.now,
  });
  return {
    trailRecords: (record: { readonly trail: string }) =>
      trail.info(record.trail, record),
  };
}

export function businessEventDeliveryOptions(
  env: ApiWorkerEnv,
  http: HttpClient,
  timers: Timers,
  createId: () => string
) {
  const sink = telemetrySink(env, http, createId);
  if (sink === undefined) return {};
  const deliverBusinessEvent = createBusinessEventDelivery(
    {
      serviceName: SERVER_SERVICE_NAME,
      serviceVersion: env.BUILD_SHA?.trim() || 'development',
      buildSha: env.BUILD_SHA?.trim() || 'development',
      environment: deploymentTelemetryEnvironment(env.DEPLOYMENT_ENVIRONMENT),
      logsUrl: sink.urls.logs,
    },
    sink.http,
    timers
  );
  return deliverBusinessEvent === undefined ? {} : { deliverBusinessEvent };
}

const passthroughDbOpen: DbOpenObserver = (work) => work();

const NO_TELEMETRY: WorkerTelemetryRuntime = {
  flushWith: () => undefined,
  forceFlush: async () => undefined,
  traceFetch: ({ ctx, run }) => run(ctx, passthroughDbOpen),
};

export function ensureWorkerTelemetry(
  env: ApiWorkerEnv,
  createId: () => string,
  http: HttpClient
): WorkerTelemetryRuntime {
  return workerTelemetryCell.get(() =>
    buildWorkerTelemetry(env, createId, http)
  );
}

function buildWorkerTelemetry(
  env: ApiWorkerEnv,
  createId: () => string,
  http: HttpClient
): WorkerTelemetryRuntime {
  if (telemetryIsDisabled(env)) return NO_TELEMETRY;
  const sink = telemetrySink(env, http, createId);
  const buildSha = env.BUILD_SHA?.trim() || 'development';
  const runtime = createWorkerTelemetry({
    monotonicNow: monotonicClock.now,
    performanceTimers: wallTimers,
    syncCohort: () => 'server',
    http: sink?.http ?? http,
    timers: wallTimers,
    instanceId: createId(),
    serviceName: SERVER_SERVICE_NAME,
    serviceVersion: buildSha,
    environment: deploymentTelemetryEnvironment(env.DEPLOYMENT_ENVIRONMENT),
    buildSha,
    traceSampleRatio: traceSampleRatioForEnv(env),
    keepFailedTraces: true,
    alwaysSampledRoots: [SCHEDULED_ROUND_SPAN],
    ...sinkOptions(sink),
    ...trailRecordOptions(env),
    ...(sink === undefined ? {} : metricOptions(env, sink)),
  });
  return withTracedFetch(env, runtime);
}

function withTracedFetch(
  env: ApiWorkerEnv,
  runtime: Pick<WorkerTelemetryRuntime, 'flushWith' | 'forceFlush'>
): WorkerTelemetryRuntime {
  const { forceFlush } = runtime;
  const { now } = wallClock;
  const flushWith = flushesTogether(env)
    ? createCoalescedFlush({ forceFlush, now, timers: wallTimers })
    : runtime.flushWith;
  const telemetry = { forceFlush, flushWith };
  return {
    ...telemetry,
    traceFetch: (args) => runTracedWorkerFetch(telemetry, args),
  };
}

async function runTracedWorkerFetch(
  telemetry: Pick<WorkerTelemetryRuntime, 'flushWith' | 'forceFlush'>,
  args: TraceFetchArgs
): Promise<Response> {
  const { request, ctx, codeFilePath, run } = args;
  const observedCtx: ExecutionContext = {
    waitUntil: observedWaitUntil(ctx.waitUntil.bind(ctx), telemetry.flushWith),
    passThroughOnException: () => ctx.passThroughOnException(),
  };
  const observeDbOpen: DbOpenObserver = (work) =>
    withSpan('db.open', work, {
      [ATTR.DB_SYSTEM_NAME]: 'postgresql',
      [ATTR.CODE_FILE_PATH]: codeFilePath,
      [ATTR.CODE_FUNCTION_NAME]: 'openReadinessSqlClient',
    });
  const parent = extractRequestContext(request.headers);
  try {
    return await context.with(parent, () =>
      withSpan(
        'worker.fetch',
        async (span) => {
          const response = await run(observedCtx, observeDbOpen);
          span.setAttribute(ATTR.HTTP_RESPONSE_STATUS_CODE, response.status);
          if (response.status >= 500) {
            span.setStatus({ code: SpanStatusCode.ERROR });
          }
          return response;
        },
        {
          [ATTR.HTTP_REQUEST_METHOD]: request.method,
          [ATTR.CODE_FILE_PATH]: codeFilePath,
          [ATTR.CODE_FUNCTION_NAME]: 'fetch',
        },
        { kind: SpanKind.SERVER }
      )
    );
  } finally {
    telemetry.flushWith(ctx.waitUntil.bind(ctx));
  }
}

export function telemetryEndpointOptions(
  env: ApiWorkerEnv,
  http: HttpClient,
  createId: () => string
) {
  const aggregate = deployedMetricsAggregate(env);
  const sink = telemetrySink(env, http, createId);
  return {
    ...(sink === undefined
      ? {}
      : { telemetryExport: { urls: sink.urls, fetch: sink.http.fetch } }),
    observabilityEnvironment: deploymentTelemetryEnvironment(
      env.DEPLOYMENT_ENVIRONMENT
    ),
    ...(aggregate === undefined
      ? {}
      : {
          ingestBrowserMetrics: (payload: ArrayBuffer) => {
            if (!hasOtlpMetricPoints(payload)) {
              return Promise.resolve(new Response(null, { status: 204 }));
            }
            return sendMetricsAggregateRequest(
              aggregateFetcher(aggregate),
              METRICS_PAGE_INGEST_PATH,
              payload
            );
          },
        }),
  };
}

const scheduledMetrics =
  createOnceCell<ReturnType<typeof buildScheduledMetrics>>();
const scheduledLog = createLogger({
  name: 'metrics-aggregate-flush',
  now: wallClock.now,
});

export function recordScheduledHeartbeat(
  env: ApiWorkerEnv,
  http: HttpClient,
  createId: () => string
):
  | {
      readonly recordDrain?: (outcome: 'success' | 'failure') => void;
      readonly forceFlush: () => Promise<void>;
    }
  | undefined {
  const environment = deploymentTelemetryEnvironment(
    env.DEPLOYMENT_ENVIRONMENT
  );
  const aggregate = deployedMetricsAggregate(env);
  if (aggregate !== undefined) {
    createMetric(pipelineHeartbeatContract(environment))(1, {
      [ATTR.DEPLOYMENT_ENVIRONMENT_NAME]: environment,
    });
    return {
      forceFlush: () =>
        flushMetricsAggregateTarget({
          fetchStub: aggregateFetcher(aggregate),
          onWarn: (message, details) => scheduledLog.warn(message, details),
        }),
    };
  }
  if (!isDeployed(env)) {
    createMetric(pipelineHeartbeatContract(environment))(1, {
      [ATTR.DEPLOYMENT_ENVIRONMENT_NAME]: environment,
    });
    return undefined;
  }
  const sink = telemetrySink(env, http, createId);
  if (sink === undefined) return undefined;
  const metrics = scheduledMetrics.get(() => buildScheduledMetrics(env, sink));
  metrics.recordHeartbeat();
  return metrics;
}

function buildScheduledMetrics(env: ApiWorkerEnv, sink: TelemetrySink) {
  const environment = deploymentTelemetryEnvironment(
    env.DEPLOYMENT_ENVIRONMENT
  );
  const { meter, forceFlush } = createWorkerMetrics({
    url: sink.urls.metrics,
    headers: {},
    http: sink.http,
    timers: wallTimers,
    environment,
    serviceName: SERVER_SERVICE_NAME,
    instanceId: 'scheduled',
  });
  const heartbeat = meter.createCounter(
    PIPELINE_HEARTBEAT_METRIC.name,
    PIPELINE_HEARTBEAT_METRIC
  );
  const runs = meter.createCounter(
    OUTBOX_DRAIN_RUNS_METRIC.name,
    OUTBOX_DRAIN_RUNS_METRIC
  );
  const dimensions = { [ATTR.DEPLOYMENT_ENVIRONMENT_NAME]: environment };
  return {
    recordHeartbeat: () => heartbeat.add(1, dimensions),
    recordDrain: (outcome: 'success' | 'failure') =>
      runs.add(1, { ...dimensions, 'app.outcome': outcome }),
    forceFlush,
  };
}

export function observeRoomAuthority<T>(work: () => Promise<T>): Promise<T> {
  return withSpan(
    'room.service.authority',
    work,
    {
      [ATTR.CODE_FILE_PATH]: 'apps/api/src/boot-dependencies.ts',
      [ATTR.CODE_FUNCTION_NAME]: 'hasAuthority',
    },
    { kind: SpanKind.CLIENT }
  );
}

export function traceBugReportRequest(
  request: Request,
  run: () => Promise<Response>
): Promise<Response> {
  const parent = extractRequestContext(request.headers);
  return context.with(parent, () =>
    withSpan(
      'worker.bug_report',
      async (span) => {
        const response = await run();
        span.setAttribute(ATTR.HTTP_RESPONSE_STATUS_CODE, response.status);
        if (response.status >= 500) {
          span.setStatus({ code: SpanStatusCode.ERROR });
        }
        return response;
      },
      {
        [ATTR.HTTP_REQUEST_METHOD]: request.method,
        [ATTR.CODE_FILE_PATH]: 'apps/api/src/root-bug-report-boot.ts',
        [ATTR.CODE_FUNCTION_NAME]: 'countedBugReportSend',
      },
      { kind: SpanKind.SERVER }
    )
  );
}
