// @io-wall-ok random

import type { ApiWorkerEnv, RoomNamespace } from '@libs/app-root-shared-ts/env';
import type { ExecutionContext } from '@libs/app-root-shared-ts/worker-handler';
import { SERVER_SERVICE_NAME } from '@libs/observability-shared-ts/service-names';
import { serviceName } from '@libs/product-identity-shared-ts/technical-names';
import { context, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import {
  monotonicClock,
  wallClock,
  wallTimers,
} from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { createScopedHttpClient } from '@pkgs/http-client-shared-ts/scoped-http-client';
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
import { observeBackgroundWork } from '@pkgs/observability-root-server-ts/observe-background-work';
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
import { createOnceCell } from './once-cell';

export const ROOM_SERVICE_NAME = serviceName('room-server');

export function isDeployed(env: {
  readonly DEPLOYMENT_PROTECTION?: string;
}): boolean {
  return Boolean(env.DEPLOYMENT_PROTECTION?.trim());
}

type CollectorEnv = {
  readonly DEPLOYMENT_PROTECTION?: string;
  readonly OBSERVABILITY_ENABLED?: string;
};

export function collector(
  env: CollectorEnv,
  url: string | undefined
): string | undefined {
  if (env.OBSERVABILITY_ENABLED?.trim() === '0') return undefined;
  const trimmed = url?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

export function localMetricsCollector(
  env: CollectorEnv,
  url: string | undefined
): string | undefined {
  return isDeployed(env) ? undefined : collector(env, url);
}

export function deployedMetricsAggregate(
  env: Pick<
    ApiWorkerEnv,
    | 'DEPLOYMENT_PROTECTION'
    | 'OBSERVABILITY_ENABLED'
    | 'OBSERVABILITY_METRICS_URL'
    | 'PUBSUB_HUB'
  >
): RoomNamespace | undefined {
  if (!isDeployed(env)) return undefined;
  if (collector(env, env.OBSERVABILITY_METRICS_URL) === undefined)
    return undefined;
  return env.PUBSUB_HUB;
}

export type WorkerTelemetryRuntime = {
  readonly forceFlush: () => Promise<void>;
  readonly flushWith: (waitUntil: (promise: Promise<unknown>) => void) => void;
};

const workerTelemetryCell = createOnceCell<WorkerTelemetryRuntime>();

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

function businessEventDeliveryOptions(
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

const NO_TELEMETRY: WorkerTelemetryRuntime = {
  flushWith: () => undefined,
  forceFlush: async () => undefined,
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

function telemetryIsDisabled(env: ApiWorkerEnv): boolean {
  const collectorUrl = collector(env, env.OBSERVABILITY_COLLECTOR_URL);
  return (
    env.OBSERVABILITY_ENABLED?.trim() === '0' ||
    (collectorUrl === undefined && !isDeployed(env))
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
  return createWorkerTelemetry({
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
}

export function serverTelemetryOptions(
  env: ApiWorkerEnv,
  http: HttpClient,
  timers: Timers
) {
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
          ingestBrowserMetrics: (payload: ArrayBuffer) =>
            sendMetricsAggregateRequest(
              (req) =>
                aggregate
                  .get(aggregate.idFromName(METRICS_AGGREGATE_NAME))
                  .fetch(req),
              METRICS_INGEST_PATH,
              payload
            ),
        }),
    ...businessEventDeliveryOptions(env, http, timers),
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

const readinessWorkerHttp = createScopedHttpClient(createGlobalHttpClient());

async function traceWorkerFetch(args: {
  readonly request: Request;
  readonly env: ApiWorkerEnv;
  readonly ctx: ExecutionContext;
  readonly codeFilePath: string;
  readonly handle: (observedCtx: ExecutionContext) => Promise<Response>;
  readonly onError: (error: unknown) => Response;
}): Promise<Response> {
  let telemetry: WorkerTelemetryRuntime = NO_TELEMETRY;
  try {
    telemetry = ensureWorkerTelemetry(
      args.env,
      () => crypto.randomUUID(),
      readinessWorkerHttp
    );
    const observedCtx: ExecutionContext = {
      waitUntil: (work) =>
        args.ctx.waitUntil(observeBackgroundWork(work, telemetry.forceFlush)),
      passThroughOnException: () => args.ctx.passThroughOnException(),
    };
    const parent = extractRequestContext(args.request.headers);
    return await context.with(parent, () =>
      withSpan(
        'worker.fetch',
        async (span) => {
          const response = await args.handle(observedCtx);
          span.setAttribute(ATTR.HTTP_RESPONSE_STATUS_CODE, response.status);
          if (response.status >= 500) {
            span.setStatus({ code: SpanStatusCode.ERROR });
          }
          return response;
        },
        {
          [ATTR.HTTP_REQUEST_METHOD]: args.request.method,
          [ATTR.CODE_FILE_PATH]: args.codeFilePath,
          [ATTR.CODE_FUNCTION_NAME]: 'fetch',
        },
        { kind: SpanKind.SERVER }
      )
    );
  } catch (err: unknown) {
    return args.onError(err);
  } finally {
    telemetry.flushWith(args.ctx.waitUntil.bind(args.ctx));
  }
}

function traceDbOpen<T>(
  codeFilePath: string,
  run: () => Promise<T>
): Promise<T> {
  return withSpan('db.open', run, {
    [ATTR.DB_SYSTEM_NAME]: 'postgresql',
    [ATTR.CODE_FILE_PATH]: codeFilePath,
    [ATTR.CODE_FUNCTION_NAME]: 'openReadinessSqlClient',
  });
}

function traceDbDisconnectError(
  codeFilePath: string,
  error: unknown
): Promise<void> {
  return withSpan('db.disconnect', () => Promise.reject(error), {
    [ATTR.DB_SYSTEM_NAME]: 'postgresql',
    [ATTR.CODE_FILE_PATH]: codeFilePath,
    [ATTR.CODE_FUNCTION_NAME]: 'disconnect',
  }).catch(() => undefined);
}

export const readinessTelemetry: {
  readonly http: ReturnType<typeof createScopedHttpClient>;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly traceFetch: typeof traceWorkerFetch;
  readonly traceDbOpen: typeof traceDbOpen;
  readonly traceDbDisconnectError: typeof traceDbDisconnectError;
} = {
  http: readinessWorkerHttp,
  clock: wallClock,
  timers: wallTimers,
  traceFetch: traceWorkerFetch,
  traceDbOpen,
  traceDbDisconnectError,
};
