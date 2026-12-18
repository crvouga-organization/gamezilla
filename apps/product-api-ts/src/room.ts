// @io-wall-ok random

import { createLazyRoomServerDurableObject } from '@libs/room-app-server-ts/lazy-room-server-durable-object';
import { monotonicClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import type { WorkerTelemetry } from '@pkgs/observability-root-server-ts/worker-worker';
import { createOnceCell } from './once-cell';
import type { RoomWorkerEnv } from './room-boot';

type RoomTelemetryRuntime = Pick<WorkerTelemetry, 'flushWith'>;

const roomTelemetryCell = createOnceCell<RoomTelemetryRuntime>();

async function loadRoomTelemetryDeps() {
  const [aggregate, workerObs, deployEnv, otlpAuth, helpers] =
    await Promise.all([
      import('@pkgs/observability-root-server-ts/metrics-aggregate-handler'),
      import('@pkgs/observability-root-server-ts/worker-worker'),
      import('@pkgs/observability-root-shared-ts/deployment-environment'),
      import('@pkgs/observability-root-shared-ts/otlp-auth'),
      import('./worker-telemetry'),
    ]);
  return { aggregate, workerObs, deployEnv, otlpAuth, helpers };
}

type RoomTelemetryDeps = Awaited<ReturnType<typeof loadRoomTelemetryDeps>>;

function buildRoomTelemetry(
  env: RoomWorkerEnv,
  deps: RoomTelemetryDeps
): RoomTelemetryRuntime {
  const collectorUrl = deps.helpers.collector(
    env,
    env.OBSERVABILITY_COLLECTOR_URL
  );
  const aggregate = deps.helpers.deployedMetricsAggregate(env);
  if (
    env.OBSERVABILITY_ENABLED?.trim() === '0' ||
    (collectorUrl === undefined && aggregate === undefined)
  ) {
    return { flushWith: () => undefined };
  }
  const buildSha = env.BUILD_SHA?.trim() || 'development';
  const authorization = deps.otlpAuth.otlpAuthorization({
    user: env.OBSERVABILITY_COLLECTOR_USER,
    token: env.OBSERVABILITY_COLLECTOR_TOKEN?.trim(),
  });
  const logsUrl = deps.helpers.collector(env, env.OBSERVABILITY_LOGS_URL);
  const metricsUrl = deps.helpers.localMetricsCollector(
    env,
    env.OBSERVABILITY_METRICS_URL
  );
  return deps.workerObs.createWorkerTelemetry({
    monotonicNow: monotonicClock.now,
    performanceTimers: wallTimers,
    syncCohort: () => 'server',
    http: createGlobalHttpClient(),
    timers: wallTimers,
    instanceId: crypto.randomUUID(),
    serviceName: deps.helpers.ROOM_SERVICE_NAME,
    serviceVersion: buildSha,
    environment: deps.deployEnv.deploymentTelemetryEnvironment(
      env.DEPLOYMENT_ENVIRONMENT
    ),
    buildSha,
    ...(collectorUrl === undefined ? {} : { otlpUrl: collectorUrl }),
    ...(logsUrl === undefined ? {} : { logsUrl }),
    ...(aggregate !== undefined
      ? {
          metricExporter: deps.aggregate.createAggregateMetricExporter((req) =>
            aggregate
              .get(aggregate.idFromName(deps.aggregate.METRICS_AGGREGATE_NAME))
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

async function loadRoomServerClass() {
  const [{ createRoomServerClass }, telemetryDeps] = await Promise.all([
    import('./room-boot'),
    loadRoomTelemetryDeps(),
  ]);
  return createRoomServerClass((env) =>
    roomTelemetryCell.get(() => buildRoomTelemetry(env, telemetryDeps))
  );
}

export const RoomServer = createLazyRoomServerDurableObject(
  loadRoomServerClass
);
