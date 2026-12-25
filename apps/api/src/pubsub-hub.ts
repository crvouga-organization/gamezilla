// @io-wall-ok random

import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import { SERVER_SERVICE_NAME } from '@libs/observability-shared-ts/service-names';
import type { createRoomAuthorityStore } from '@libs/room-app-server-ts/room-authority-hub';
import { isRoomAuthorityPath } from '@libs/room-app-server-ts/room-authority-paths';
import { crash } from '@pkgs/assert-root-shared-ts/crash';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import type { createMetricsAggregator } from '@pkgs/observability-root-server-ts/metrics-aggregate-handler';
import { deploymentTelemetryEnvironment } from '@pkgs/observability-root-shared-ts/deployment-environment';
import type {
  createHubDurableObjectClass,
  HubDurableObjectState,
} from '@pkgs/pubsub-websocket-server-ts/durable-object-hub';

const METRICS_INGEST_PATH = '/__metrics/ingest';
const METRICS_FLUSH_PATH = '/__metrics/flush';

const hubLog = createLogger({ name: 'pubsub-hub', now: wallClock.now });

type MetricsAggregator = ReturnType<typeof createMetricsAggregator>;
type RoomAuthorityStore = ReturnType<typeof createRoomAuthorityStore>;
type HubHost = InstanceType<ReturnType<typeof createHubDurableObjectClass>>;

export class PubSubHub {
  private readonly ctx: HubDurableObjectState;
  private readonly env: ApiWorkerEnv;
  private hubHostPromise: Promise<HubHost> | undefined;
  private metricsAggregatorPromise: Promise<MetricsAggregator> | undefined;
  private roomAuthorityPromise: Promise<RoomAuthorityStore> | undefined;

  constructor(ctx: HubDurableObjectState, env: ApiWorkerEnv = {}) {
    crash(ctx !== null && ctx !== undefined, 'pubsub hub durable object state');
    crash(env !== null && env !== undefined, 'pubsub hub env');
    this.ctx = ctx;
    this.env = env;
  }

  private getHubHost(): Promise<HubHost> {
    crash(this.ctx !== null && this.ctx !== undefined, 'pubsub hub context');
    const ctx = this.ctx;
    this.hubHostPromise ??= import(
      '@pkgs/pubsub-websocket-server-ts/durable-object-hub'
    )
      .then(({ createHubDurableObjectClass: build }) => {
        const BasePubSubHub = build({
          createId: () => crypto.randomUUID(),
          logger: hubLog,
        });
        return new BasePubSubHub(ctx);
      })
      .catch((error: unknown) => {
        this.hubHostPromise = undefined;
        throw error;
      });
    return this.hubHostPromise;
  }

  private getRoomAuthority(): Promise<RoomAuthorityStore> {
    crash(
      this.ctx.storage !== null && this.ctx.storage !== undefined,
      'pubsub hub storage for room authority'
    );
    const storage = this.ctx.storage;
    this.roomAuthorityPromise ??= import(
      '@libs/room-app-server-ts/room-authority-hub'
    )
      .then(({ createRoomAuthorityStore: build }) => build(storage))
      .catch((error: unknown) => {
        this.roomAuthorityPromise = undefined;
        throw error;
      });
    return this.roomAuthorityPromise;
  }

  private getAggregator(): Promise<MetricsAggregator> {
    crash(
      this.ctx.storage !== null && this.ctx.storage !== undefined,
      'pubsub hub storage for metrics aggregator'
    );
    const storage = this.ctx.storage;
    this.metricsAggregatorPromise ??= Promise.all([
      import('@pkgs/observability-root-server-ts/metrics-aggregate-handler'),
      import('@pkgs/observability-archive-shared-ts/otlp-archive-sink'),
      import('./telemetry-config'),
    ])
      .then(([{ createMetricsAggregator: build }, sink, config]) => {
        const { createOtlpArchiveHttp, OTLP_ARCHIVE_URLS } = sink;
        const { deployedTelemetryArchive } = config;
        const http = createGlobalHttpClient();
        const archive = deployedTelemetryArchive(this.env, http);
        const environment = deploymentTelemetryEnvironment(
          this.env.DEPLOYMENT_ENVIRONMENT
        );
        return build({
          storage,
          defaultServiceName: SERVER_SERVICE_NAME,
          environment,
          metricsUrl: archive === null ? undefined : OTLP_ARCHIVE_URLS.metrics,
          clock: wallClock,
          timers: wallTimers,
          http:
            archive === null
              ? http
              : createOtlpArchiveHttp({
                  store: archive,
                  environment,
                  now: wallClock.now,
                  id: () => crypto.randomUUID(),
                }),
          onWarn: (message, details) => hubLog.warn(message, details),
        });
      })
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
    return (await this.getHubHost()).fetch(request);
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer
  ): Promise<void> {
    return (await this.getHubHost()).webSocketMessage(ws, message);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    return (await this.getHubHost()).webSocketClose(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    return (await this.getHubHost()).webSocketError(ws);
  }
}
