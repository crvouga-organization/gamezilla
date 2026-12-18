import { monotonicClock } from '@pkgs/clock-shared-ts/wall';

// @io-wall-ok random

import type { RoomNamespace } from '@libs/app-root-shared-ts/env';
import {
  type DurableObjectClass,
  type DurableObjectInstance,
  type DurableObjectInstanceState,
  installPingAutoResponse,
} from '@libs/room-app-server-ts/ping-auto-response';
import type { RoomServerEnv } from '@libs/room-app-shared-ts/room-server-env';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import type { WorkerTelemetry } from '@pkgs/observability-root-server-ts/worker-worker';
import { deploymentTelemetryEnvironment } from '@pkgs/observability-root-shared-ts/deployment-environment';
import { otlpAuthorization } from '@pkgs/observability-root-shared-ts/otlp-auth';
import { createOnceCell } from './once-cell';

type RoomWorkerEnv = {
  readonly ROOM?: RoomNamespace;
  readonly PUBSUB_HUB?: RoomNamespace;
  readonly BUILD_SHA?: string;
  readonly OBSERVABILITY_COLLECTOR_TOKEN?: string;
  readonly OBSERVABILITY_COLLECTOR_URL?: string;
  readonly OBSERVABILITY_LOGS_URL?: string;
  readonly OBSERVABILITY_METRICS_URL?: string;
  readonly OBSERVABILITY_COLLECTOR_USER?: string;
  readonly OBSERVABILITY_ENABLED?: string;
  readonly DEPLOYMENT_ENVIRONMENT?: string;
  readonly DEPLOYMENT_PROTECTION?: string;
};

type RoomTelemetryRuntime = Pick<WorkerTelemetry, 'flushWith'>;

const roomTelemetryCell = createOnceCell<RoomTelemetryRuntime>();

type RoomTelemetryDeps = {
  readonly createWorkerTelemetry: typeof import('@pkgs/observability-root-server-ts/worker-worker').createWorkerTelemetry;
  readonly createAggregateMetricExporter: typeof import('@pkgs/observability-root-server-ts/metrics-aggregate-handler').createAggregateMetricExporter;
  readonly METRICS_AGGREGATE_NAME: string;
  readonly collector: typeof import('./worker-telemetry').collector;
  readonly deployedMetricsAggregate: typeof import('./worker-telemetry').deployedMetricsAggregate;
  readonly localMetricsCollector: typeof import('./worker-telemetry').localMetricsCollector;
  readonly ROOM_SERVICE_NAME: string;
};

function buildRoomTelemetry(
  env: RoomWorkerEnv,
  telemetryDeps: RoomTelemetryDeps
): RoomTelemetryRuntime {
  const collectorUrl = telemetryDeps.collector(
    env,
    env.OBSERVABILITY_COLLECTOR_URL
  );
  const aggregate = telemetryDeps.deployedMetricsAggregate(env);
  if (
    env.OBSERVABILITY_ENABLED?.trim() === '0' ||
    (collectorUrl === undefined && aggregate === undefined)
  )
    return { flushWith: () => undefined };
  const buildSha = env.BUILD_SHA?.trim() || 'development';
  const authorization = otlpAuthorization({
    user: env.OBSERVABILITY_COLLECTOR_USER,
    token: env.OBSERVABILITY_COLLECTOR_TOKEN?.trim(),
  });
  const logsUrl = telemetryDeps.collector(env, env.OBSERVABILITY_LOGS_URL);
  const metricsUrl = telemetryDeps.localMetricsCollector(
    env,
    env.OBSERVABILITY_METRICS_URL
  );
  const instanceId = crypto.randomUUID();
  return telemetryDeps.createWorkerTelemetry({
    monotonicNow: monotonicClock.now,
    performanceTimers: wallTimers,
    syncCohort: () => 'server',
    http: createGlobalHttpClient(),
    timers: wallTimers,
    instanceId,
    serviceName: telemetryDeps.ROOM_SERVICE_NAME,
    serviceVersion: buildSha,
    environment: deploymentTelemetryEnvironment(env.DEPLOYMENT_ENVIRONMENT),
    buildSha,
    ...(collectorUrl === undefined ? {} : { otlpUrl: collectorUrl }),
    ...(logsUrl === undefined ? {} : { logsUrl }),
    ...(aggregate !== undefined
      ? {
          metricExporter: telemetryDeps.createAggregateMetricExporter((req) =>
            aggregate
              .get(aggregate.idFromName(telemetryDeps.METRICS_AGGREGATE_NAME))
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

function unpredictableRandom(): number {
  const [high, low] = crypto.getRandomValues(new Uint32Array(2));
  return (
    ((present(high, 'high') >>> 5) * 67108864 + (present(low, 'low') >>> 6)) /
    9007199254740992
  );
}

const roomEnv: RoomServerEnv = {
  clock: wallClock,
  timers: wallTimers,
  createId: () => crypto.randomUUID(),
  random: unpredictableRandom,
  seed: 1n,
};

function createRoomClassLoader() {
  let pending: Promise<DurableObjectClass<RoomWorkerEnv>> | undefined;
  return (): Promise<DurableObjectClass<RoomWorkerEnv>> => {
    pending ??= Promise.all([
      import('@libs/room-app-server-ts/create-room-server-durable-object'),
      import('@pkgs/observability-root-server-ts/worker-worker'),
      import('@pkgs/observability-root-server-ts/metrics-aggregate-handler'),
      import('./worker-telemetry'),
    ])
      .then(([roomMod, workerMod, aggregateMod, telemetryMod]) =>
        roomMod.createRoomServerDurableObject(roomEnv, (env: RoomWorkerEnv) =>
          roomTelemetryCell.get(() =>
            buildRoomTelemetry(env, {
              createWorkerTelemetry: workerMod.createWorkerTelemetry,
              createAggregateMetricExporter:
                aggregateMod.createAggregateMetricExporter,
              METRICS_AGGREGATE_NAME: aggregateMod.METRICS_AGGREGATE_NAME,
              collector: telemetryMod.collector,
              deployedMetricsAggregate: telemetryMod.deployedMetricsAggregate,
              localMetricsCollector: telemetryMod.localMetricsCollector,
              ROOM_SERVICE_NAME: telemetryMod.ROOM_SERVICE_NAME,
            })
          )
        )
      )
      .catch((error: unknown) => {
        pending = undefined;
        throw error;
      });
    return pending;
  };
}

const loadRoomServerClass = createRoomClassLoader();

export class RoomServer implements DurableObjectInstance {
  private readonly ctx: DurableObjectInstanceState;
  private readonly env: RoomWorkerEnv;
  private inner: DurableObjectInstance | undefined;
  private innerPending: Promise<DurableObjectInstance> | undefined;

  constructor(ctx: DurableObjectInstanceState, env: RoomWorkerEnv) {
    this.ctx = ctx;
    this.env = env;
    installPingAutoResponse(ctx);
  }

  private ensureInner(): Promise<DurableObjectInstance> {
    if (this.inner !== undefined) return Promise.resolve(this.inner);
    this.innerPending ??= loadRoomServerClass()
      .then((RuntimeRoomServer) => {
        const instance = new RuntimeRoomServer(this.ctx, this.env);
        this.inner = instance;
        return instance;
      })
      .catch((error: unknown) => {
        this.innerPending = undefined;
        throw error;
      });
    return this.innerPending;
  }

  async alarm(): Promise<void> {
    const inner = await this.ensureInner();
    await inner.alarm?.();
  }

  async fetch(request: Request): Promise<Response> {
    const inner = await this.ensureInner();
    return inner.fetch(request);
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer
  ): Promise<void> {
    const inner = await this.ensureInner();
    await inner.webSocketMessage?.(ws, message);
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    const inner = await this.ensureInner();
    await inner.webSocketError?.(ws, error);
  }

  webSocketClose(ws: WebSocket, code: number, reason: string): void {
    this.inner?.webSocketClose?.(ws, code, reason);
  }
}
