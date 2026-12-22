import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import type { ExecutionContext } from '@libs/app-root-shared-ts/worker-handler';
import { SERVER_SERVICE_NAME } from '@libs/observability-shared-ts/service-names';
import { context, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import {
  monotonicClock,
  wallClock,
  wallTimers,
} from '@pkgs/clock-shared-ts/wall';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import { createBusinessEventDelivery } from '@pkgs/observability-root-server-ts/event-delivery';
import {
  createAggregateMetricExporter,
  flushMetricsAggregateTarget,
  METRICS_AGGREGATE_NAME,
  METRICS_INGEST_PATH,
  sendMetricsAggregateRequest,
} from '@pkgs/observability-root-server-ts/metrics-aggregate-handler';
import { observedWaitUntil } from '@pkgs/observability-root-server-ts/observe-background-work';
import {
  createWorkerMetrics,
  createWorkerTelemetry,
  extractRequestContext,
} from '@pkgs/observability-root-server-ts/worker-worker';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import { deploymentTelemetryEnvironment } from '@pkgs/observability-root-shared-ts/deployment-environment';
import { createMetric } from '@pkgs/observability-root-shared-ts/metric-contract';
import { otlpAuthorization } from '@pkgs/observability-root-shared-ts/otlp-auth';
import { OUTBOX_DRAIN_RUNS_METRIC } from '@pkgs/observability-root-shared-ts/outbox-metrics';
import {
  PIPELINE_HEARTBEAT_METRIC,
  pipelineHeartbeatContract,
} from '@pkgs/observability-root-shared-ts/pipeline-metrics';
import { withSpan } from '@pkgs/observability-root-shared-ts/span';
import { createCoalescedFlush } from './coalesced-flush';
import { createOnceCell } from './once-cell';
import {
  collector,
  deployedMetricsAggregate,
  flushesTogether,
  isDeployed,
  localMetricsCollector,
  ROOM_SERVICE_NAME,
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

const workerTelemetryCell = createOnceCell<WorkerTelemetryRuntime>();
const roomTelemetryCell =
  createOnceCell<Pick<WorkerTelemetryRuntime, 'flushWith'>>();

type RoomTelemetryEnv = Pick<
  ApiWorkerEnv,
  | 'BUILD_SHA'
  | 'DEPLOYMENT_ENVIRONMENT'
  | 'DEPLOYMENT_PROTECTION'
  | 'OBSERVABILITY_COLLECTOR_TOKEN'
  | 'OBSERVABILITY_COLLECTOR_URL'
  | 'OBSERVABILITY_COLLECTOR_USER'
  | 'OBSERVABILITY_ENABLED'
  | 'OBSERVABILITY_LOGS_URL'
  | 'OBSERVABILITY_METRICS_URL'
  | 'PUBSUB_HUB'
>;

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
  const collectorUrl = collector(env, env.OBSERVABILITY_COLLECTOR_URL);
  const aggregate = deployedMetricsAggregate(env);
  if (
    env.OBSERVABILITY_ENABLED?.trim() === '0' ||
    (collectorUrl === undefined && aggregate === undefined)
  ) {
    return { flushWith: () => undefined };
  }
  const buildSha = env.BUILD_SHA?.trim() || 'development';
  const authorization = otlpAuthorization({
    user: env.OBSERVABILITY_COLLECTOR_USER,
    token: env.OBSERVABILITY_COLLECTOR_TOKEN?.trim(),
  });
  const logsUrl = collector(env, env.OBSERVABILITY_LOGS_URL);
  const metricsUrl = localMetricsCollector(env, env.OBSERVABILITY_METRICS_URL);
  return createWorkerTelemetry({
    monotonicNow: monotonicClock.now,
    performanceTimers: wallTimers,
    syncCohort: () => 'server',
    http,
    timers: wallTimers,
    instanceId: createId(),
    serviceName: ROOM_SERVICE_NAME,
    serviceVersion: buildSha,
    environment: deploymentTelemetryEnvironment(env.DEPLOYMENT_ENVIRONMENT),
    buildSha,
    traceSampleRatio: traceSampleRatioForEnv(env),
    keepFailedTraces: true,
    ...(collectorUrl === undefined ? {} : { otlpUrl: collectorUrl }),
    ...(logsUrl === undefined ? {} : { logsUrl }),
    ...(aggregate !== undefined
      ? {
          metricExporter: createAggregateMetricExporter((req) =>
            aggregate
              .get(aggregate.idFromName(METRICS_AGGREGATE_NAME))
              .fetch(req)
          ),
        }
      : metricsUrl === undefined
        ? {}
        : { metricsUrl }),
    ...(authorization === undefined
      ? {}
      : { otlpHeaders: { Authorization: authorization } }),
  });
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
  timers: Timers
) {
  const logsUrl = collector(env, env.OBSERVABILITY_LOGS_URL);
  if (logsUrl === undefined) return {};
  const authorization = otlpAuthorization({
    user: env.OBSERVABILITY_COLLECTOR_USER,
    token: env.OBSERVABILITY_COLLECTOR_TOKEN,
  });
  const deliverBusinessEvent = createBusinessEventDelivery(
    {
      serviceName: SERVER_SERVICE_NAME,
      serviceVersion: env.BUILD_SHA?.trim() || 'development',
      buildSha: env.BUILD_SHA?.trim() || 'development',
      environment: deploymentTelemetryEnvironment(env.DEPLOYMENT_ENVIRONMENT),
      logsUrl,
      ...(authorization === undefined
        ? {}
        : { otlpHeaders: { Authorization: authorization } }),
    },
    http,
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
  const collectorUrl = collector(env, env.OBSERVABILITY_COLLECTOR_URL);
  const buildSha = env.BUILD_SHA?.trim() || 'development';
  const authorization = otlpAuthorization({
    user: env.OBSERVABILITY_COLLECTOR_USER,
    token: env.OBSERVABILITY_COLLECTOR_TOKEN?.trim(),
  });
  const logsUrl = collector(env, env.OBSERVABILITY_LOGS_URL);
  const aggregate = deployedMetricsAggregate(env);
  const metricsUrl = localMetricsCollector(env, env.OBSERVABILITY_METRICS_URL);
  const instanceId = createId();
  const runtime = createWorkerTelemetry({
    monotonicNow: monotonicClock.now,
    performanceTimers: wallTimers,
    syncCohort: () => 'server',
    http,
    timers: wallTimers,
    instanceId,
    serviceName: SERVER_SERVICE_NAME,
    serviceVersion: buildSha,
    environment: deploymentTelemetryEnvironment(env.DEPLOYMENT_ENVIRONMENT),
    buildSha,
    traceSampleRatio: traceSampleRatioForEnv(env),
    keepFailedTraces: true,
    alwaysSampledRoots: [SCHEDULED_ROUND_SPAN],
    ...(collectorUrl === undefined ? {} : { otlpUrl: collectorUrl }),
    ...trailRecordOptions(env),
    ...(logsUrl === undefined ? {} : { logsUrl }),
    ...(aggregate !== undefined
      ? {
          metricExporter: createAggregateMetricExporter((req) =>
            aggregate
              .get(aggregate.idFromName(METRICS_AGGREGATE_NAME))
              .fetch(req)
          ),
        }
      : metricsUrl === undefined
        ? {}
        : { metricsUrl }),
    ...(authorization === undefined
      ? {}
      : { otlpHeaders: { Authorization: authorization } }),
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

export function telemetryEndpointOptions(env: ApiWorkerEnv) {
  const aggregate = deployedMetricsAggregate(env);
  return {
    observabilityCollectorUrl:
      collector(env, env.OBSERVABILITY_COLLECTOR_URL) ?? null,
    observabilityLogsUrl: collector(env, env.OBSERVABILITY_LOGS_URL) ?? null,
    observabilityMetricsUrl:
      collector(env, env.OBSERVABILITY_METRICS_URL) ?? null,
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
              (req) =>
                aggregate
                  .get(aggregate.idFromName(METRICS_AGGREGATE_NAME))
                  .fetch(req),
              METRICS_INGEST_PATH,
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
  http: HttpClient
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
          fetchStub: (req) =>
            aggregate
              .get(aggregate.idFromName(METRICS_AGGREGATE_NAME))
              .fetch(req),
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
  const url = collector(env, env.OBSERVABILITY_METRICS_URL);
  if (url === undefined) return undefined;
  const metrics = scheduledMetrics.get(() =>
    buildScheduledMetrics(env, http, url)
  );
  metrics.recordHeartbeat();
  return metrics;
}

function buildScheduledMetrics(
  env: ApiWorkerEnv,
  http: HttpClient,
  url: string
) {
  const environment = deploymentTelemetryEnvironment(
    env.DEPLOYMENT_ENVIRONMENT
  );
  const authorization = otlpAuthorization({
    user: env.OBSERVABILITY_COLLECTOR_USER,
    token: env.OBSERVABILITY_COLLECTOR_TOKEN,
  });
  const { meter, forceFlush } = createWorkerMetrics({
    url,
    headers:
      authorization === undefined ? {} : { Authorization: authorization },
    http,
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
      [ATTR.CODE_FILE_PATH]: 'apps/product-api-ts/src/boot-dependencies.ts',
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
        [ATTR.CODE_FILE_PATH]:
          'apps/product-api-ts/src/root-bug-report-boot.ts',
        [ATTR.CODE_FUNCTION_NAME]: 'countedBugReportSend',
      },
      { kind: SpanKind.SERVER }
    )
  );
}
