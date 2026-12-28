// @io-wall-ok random

import { crash } from '@platform/assert-shared/crash';
import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { createLogger } from '@platform/logger-shared/logger';
import type { createTelemetryBatcher } from '@platform/observability-archive-shared/archive-batcher';
import type { createMetricsAggregator } from '@platform/observability-server/metrics-aggregate-handler';
import { deploymentTelemetryEnvironment } from '@platform/observability-shared/deployment-environment';
import type {
  createHubDurableObjectClass,
  HubDurableObjectState,
} from '@platform/pubsub-websocket-server/durable-object-hub';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { SERVER_SERVICE_NAME } from '@product/infra-observability-shared/service-names';
import type { createRoomAuthorityStore } from '@product/room-app-server/room-authority-hub';
import { isRoomAuthorityPath } from '@product/room-app-server/room-authority-paths';

const METRICS_INGEST_PATH = '/__metrics/ingest';
const METRICS_FLUSH_PATH = '/__metrics/flush';
const TELEMETRY_BATCH_PATH = '/__telemetry/batch';

const hubLog = createLogger({ name: 'pubsub-hub', now: wallClock.now });

type MetricsAggregator = ReturnType<typeof createMetricsAggregator>;
type TelemetryBatcher = ReturnType<typeof createTelemetryBatcher>;
type RoomAuthorityStore = ReturnType<typeof createRoomAuthorityStore>;
type HubHost = InstanceType<ReturnType<typeof createHubDurableObjectClass>>;

export class PubSubHub {
  private readonly ctx: HubDurableObjectState;
  private readonly env: ApiWorkerEnv;
  private hubHostPromise: Promise<HubHost> | undefined;
  private metricsAggregatorPromise: Promise<MetricsAggregator> | undefined;
  private telemetryBatcherPromise: Promise<TelemetryBatcher> | undefined;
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
      '@platform/pubsub-websocket-server/durable-object-hub'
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
      '@product/room-app-server/room-authority-hub'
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
      import('@platform/observability-server/metrics-aggregate-handler'),
      import('@platform/observability-archive-shared/otlp-archive-sink'),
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

  private getTelemetryBatcher(): Promise<TelemetryBatcher> {
    crash(this.env !== null && this.env !== undefined, 'pubsub hub env');
    this.telemetryBatcherPromise ??= Promise.all([
      import('@platform/observability-archive-shared/archive-batcher'),
      import('@platform/observability-archive-shared/otlp-archive-sink'),
      import('./telemetry-config'),
    ])
      .then(([{ createTelemetryBatcher: build }, sink, config]) => {
        const store = config.deployedTelemetryArchive(
          this.env,
          createGlobalHttpClient()
        );
        crash(store !== null, 'telemetry batches need the telemetry archive');
        return build({
          archive: sink.createOtlpArchiveHttp({
            store,
            environment: deploymentTelemetryEnvironment(
              this.env.DEPLOYMENT_ENVIRONMENT
            ),
            now: wallClock.now,
            id: () => crypto.randomUUID(),
          }),
          now: wallClock.now,
          timers: wallTimers,
          onWarn: (message, details) => hubLog.warn(message, details),
        });
      })
      .catch((error: unknown) => {
        this.telemetryBatcherPromise = undefined;
        throw error;
      });
    return this.telemetryBatcherPromise;
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (isRoomAuthorityPath(path)) {
      return (await this.getRoomAuthority()).fetch(request);
    }
    if (path === METRICS_INGEST_PATH || path === METRICS_FLUSH_PATH) {
      return (await this.getAggregator()).fetch(request);
    }
    if (path === TELEMETRY_BATCH_PATH) {
      return (await this.getTelemetryBatcher()).fetch(request);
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
