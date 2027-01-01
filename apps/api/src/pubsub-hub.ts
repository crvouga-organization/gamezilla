// @io-wall-ok random

import { crash } from '@platform/assert-shared/crash';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { createLogger } from '@platform/logger-shared/logger';
import type { createMetricsAggregator } from '@platform/observability-server/metrics-aggregate-handler';
import type {
  createHubDurableObjectClass,
  HubDurableObjectState,
} from '@platform/pubsub-websocket-server/durable-object-hub';
import type { HubMuxHandler } from '@platform/pubsub-websocket-server/hub';
import type { PositionsSource } from '@platform/pubsub-websocket-server/shared-reading';
import { isFeatureFlagEnabled } from '@product/app-config-shared/feature-flags';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { readFeatureFlagOverrides } from '@product/app-root-shared/feature-flags';
import {
  createRoomAuthorityStore,
  isRoomAuthorityPath,
} from '@product/room-app-server/room-authority-hub';
import type { HubTelemetryArgs, HubTelemetryBatcher } from './hub-telemetry';

const METRICS_INGEST_PATH = '/__metrics/ingest';
const METRICS_FLUSH_PATH = '/__metrics/flush';
const TELEMETRY_BATCH_PATH = '/__telemetry/batch';

const hubLog = createLogger({ name: 'pubsub-hub', now: wallClock.now });

type HubMetricsAggregator = ReturnType<typeof createMetricsAggregator>;
type RoomAuthorityStore = ReturnType<typeof createRoomAuthorityStore>;
type HubHost = InstanceType<ReturnType<typeof createHubDurableObjectClass>>;

export class PubSubHub {
  private readonly ctx: HubDurableObjectState;
  private readonly env: ApiWorkerEnv;
  private hubHostPromise: Promise<HubHost> | undefined;
  private metricsAggregatorPromise: Promise<HubMetricsAggregator> | undefined;
  private telemetryBatcherPromise: Promise<HubTelemetryBatcher> | undefined;
  private roomAuthority: RoomAuthorityStore | undefined;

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
          positions: this.positionsSource(),
          ring: this.env.PUBSUB_HUB && { hubs: this.env.PUBSUB_HUB },
          now: wallClock.now,
          mux: this.muxHandler(),
        });
        return new BasePubSubHub(ctx);
      })
      .catch((error: unknown) => {
        this.hubHostPromise = undefined;
        throw error;
      });
    return this.hubHostPromise;
  }

  private muxHandler(): HubMuxHandler | undefined {
    const overrides = readFeatureFlagOverrides(this.env);
    if (!isFeatureFlagEnabled('mux_session_ws', { overrides })) {
      return undefined;
    }
    return {
      syncQuery: async () => ({ kind: 'http', reason: 'busy' }),
      syncMutate: async () => ({ kind: 'http', reason: 'busy' }),
      obsBeat: async () => ({ kind: 'ok' }),
      obsEnd: async () => ({ kind: 'ok' }),
      obsTelemetry: async () => ({ kind: 'ok' }),
      authRebind: async () => ({
        kind: 'revoked',
        reason: 'session_revoked',
        epoch: 0,
      }),
    };
  }

  private positionsSource(): PositionsSource | undefined {
    const { env } = this;
    const hasDatabase =
      env.HYPERDRIVE !== undefined || env.DATABASE_URL !== undefined;
    if (!hasDatabase) return undefined;
    return {
      timers: wallTimers,
      read: async (topics) => {
        const { readHubPositions } = await import('./hub-positions');
        return await readHubPositions(env, topics, wallClock.now);
      },
      onFailure: (error) =>
        hubLog.warn('topic positions could not be read', { error }),
    };
  }

  private getRoomAuthority(): RoomAuthorityStore {
    crash(
      this.ctx.storage !== null && this.ctx.storage !== undefined,
      'pubsub hub storage for room authority'
    );
    const storage = this.ctx.storage;
    this.roomAuthority ??= createRoomAuthorityStore(storage);
    return this.roomAuthority;
  }

  private hubTelemetryArgs(
    storage: HubTelemetryArgs['storage']
  ): HubTelemetryArgs {
    return {
      env: this.env,
      storage,
      clock: wallClock,
      timers: wallTimers,
      http: createGlobalHttpClient(),
      createId: () => crypto.randomUUID(),
      onWarn: (message, details) => hubLog.warn(message, details),
    };
  }

  private getAggregator(): Promise<HubMetricsAggregator> {
    const { storage } = this.ctx;
    crash(
      storage !== null && storage !== undefined,
      'pubsub hub storage for metrics'
    );
    const args = this.hubTelemetryArgs(storage);
    this.metricsAggregatorPromise ??= Promise.all([
      import('@platform/observability-server/metrics-aggregate-handler'),
      import('./hub-telemetry'),
    ])
      .then(([{ createMetricsAggregator: build }, { hubMetricsOptions }]) =>
        build(hubMetricsOptions(args))
      )
      .catch((error: unknown) => {
        this.metricsAggregatorPromise = undefined;
        throw error;
      });
    return this.metricsAggregatorPromise;
  }

  private getTelemetryBatcher(): Promise<HubTelemetryBatcher> {
    const { storage } = this.ctx;
    crash(
      storage !== null && storage !== undefined,
      'pubsub hub storage for telemetry'
    );
    const args = this.hubTelemetryArgs(storage);
    this.telemetryBatcherPromise ??= import('./hub-telemetry')
      .then(({ createHubTelemetryBatcher: build }) => build(args))
      .catch((error: unknown) => {
        this.telemetryBatcherPromise = undefined;
        throw error;
      });
    return this.telemetryBatcherPromise;
  }

  private async flushTelemetry(request: Request): Promise<Response> {
    const [metrics] = await Promise.all([
      this.getAggregator().then((aggregator) => aggregator.fetch(request)),
      this.getTelemetryBatcher()
        .then((batcher) => batcher.flush())
        .catch((error: unknown) =>
          hubLog.warn('telemetry batches could not be flushed', { error })
        ),
    ]);
    return metrics;
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (isRoomAuthorityPath(path)) {
      return this.getRoomAuthority().fetch(request);
    }
    if (path === METRICS_INGEST_PATH) {
      return (await this.getAggregator()).fetch(request);
    }
    if (path === METRICS_FLUSH_PATH) return this.flushTelemetry(request);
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
