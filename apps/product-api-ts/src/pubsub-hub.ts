// @io-wall-ok random

import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import { SERVER_SERVICE_NAME } from '@libs/observability-shared-ts/service-names';
import type { createRoomAuthorityStore } from '@libs/room-app-server-ts/room-authority-hub';
import { isRoomAuthorityPath } from '@libs/room-app-server-ts/room-authority-paths';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import type { createMetricsAggregator } from '@pkgs/observability-root-server-ts/metrics-aggregate-handler';
import { deploymentTelemetryEnvironment } from '@pkgs/observability-root-shared-ts/deployment-environment';
import {
  createHubDurableObjectClass,
  type HubDurableObjectState,
} from '@pkgs/pubsub-websocket-server-ts/durable-object-hub';

const METRICS_INGEST_PATH = '/__metrics/ingest';
const METRICS_FLUSH_PATH = '/__metrics/flush';
const HUB_IDLE_RESIDENCY_MS = 120_000;

const hubLog = createLogger({ name: 'pubsub-hub', now: wallClock.now });
const BasePubSubHub = createHubDurableObjectClass({
  createId: () => crypto.randomUUID(),
  logger: hubLog,
  residency: { timers: wallTimers, idleMs: HUB_IDLE_RESIDENCY_MS },
});

function aggregateMetricsUrl(env: ApiWorkerEnv): string | undefined {
  if (env.OBSERVABILITY_ENABLED?.trim() === '0') return undefined;
  const trimmed = env.OBSERVABILITY_METRICS_URL?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

type MetricsAggregator = ReturnType<typeof createMetricsAggregator>;
type RoomAuthorityStore = ReturnType<typeof createRoomAuthorityStore>;

export class PubSubHub {
  private readonly hubHost: InstanceType<typeof BasePubSubHub>;
  private readonly ctx: HubDurableObjectState;
  private readonly env: ApiWorkerEnv;
  private metricsAggregatorPromise: Promise<MetricsAggregator> | undefined;
  private roomAuthorityPromise: Promise<RoomAuthorityStore> | undefined;

  constructor(ctx: HubDurableObjectState, env: ApiWorkerEnv = {}) {
    this.ctx = ctx;
    this.env = env;
    this.hubHost = new BasePubSubHub(ctx);
  }

  private getRoomAuthority(): Promise<RoomAuthorityStore> {
    this.roomAuthorityPromise ??= import(
      '@libs/room-app-server-ts/room-authority-hub'
    )
      .then(({ createRoomAuthorityStore: build }) => build(this.ctx.storage))
      .catch((error: unknown) => {
        this.roomAuthorityPromise = undefined;
        throw error;
      });
    return this.roomAuthorityPromise;
  }

  private getAggregator(): Promise<MetricsAggregator> {
    this.metricsAggregatorPromise ??= import(
      '@pkgs/observability-root-server-ts/metrics-aggregate-handler'
    )
      .then(({ createMetricsAggregator: build }) =>
        build({
          storage: this.ctx.storage,
          defaultServiceName: SERVER_SERVICE_NAME,
          environment: deploymentTelemetryEnvironment(
            this.env.DEPLOYMENT_ENVIRONMENT
          ),
          metricsUrl: aggregateMetricsUrl(this.env),
          collectorUser: this.env.OBSERVABILITY_COLLECTOR_USER,
          collectorToken: this.env.OBSERVABILITY_COLLECTOR_TOKEN?.trim(),
          clock: wallClock,
          timers: wallTimers,
          http: createGlobalHttpClient(),
          onWarn: (message, details) => hubLog.warn(message, details),
        })
      )
      .catch((error: unknown) => {
        this.metricsAggregatorPromise = undefined;
        throw error;
      });
    return this.metricsAggregatorPromise;
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (isRoomAuthorityPath(path)) {
      return (await this.getRoomAuthority()).fetch(request);
    }
    if (path === METRICS_INGEST_PATH || path === METRICS_FLUSH_PATH) {
      return (await this.getAggregator()).fetch(request);
    }
    return this.hubHost.fetch(request);
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer
  ): Promise<void> {
    return this.hubHost.webSocketMessage(ws, message);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    return this.hubHost.webSocketClose(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    return this.hubHost.webSocketError(ws);
  }
}
