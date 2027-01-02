// @io-wall-ok random

import { crash } from '@platform/assert-shared/crash';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { createLogger } from '@platform/logger-shared/logger';
import { createMetricsAggregator } from '@platform/observability-server/metrics-aggregate-handler';
import type {
  createHubDurableObjectClass,
  HubDurableObjectState,
} from '@platform/pubsub-websocket-server/durable-object-hub';
import type { HubMuxHandler } from '@platform/pubsub-websocket-server/hub';
import {
  HUB_MUX_HEADER,
  HUB_MUX_IDENTITY_HEADER,
} from '@platform/pubsub-websocket-server/hub-headers';
import {
  decodeHubMuxIdentity,
  type HubMuxIdentity,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import { withLocalHubDispatch } from '@platform/pubsub-websocket-server/hub-publisher';
import type { PositionsSource } from '@platform/pubsub-websocket-server/shared-reading';
import { FEATURE_FLAGS } from '@product/app-config-shared/feature-flags';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import {
  type FeatureFlagRegistry,
  isMuxEnabledForSubject,
  isMuxFlagKilled,
  readFeatureFlagOverrides,
} from '@product/app-root-shared/feature-flags';
import { RESERVE_OPPONENT_SEARCH } from '@product/app-root-shared/live-requests';
import {
  createRoomAuthorityStore,
  isRoomAuthorityPath,
} from '@product/room-app-server/room-authority-hub';
import {
  createHubTelemetryBatcher,
  type HubTelemetryArgs,
  type HubTelemetryBatcher,
  hubMetricsOptions,
} from './hub-telemetry';
import { MuxTokenStore } from './mux-token-store';

const METRICS_INGEST_PATH = '/__metrics/ingest';
const METRICS_FLUSH_PATH = '/__metrics/flush';
const TELEMETRY_BATCH_PATH = '/__telemetry/batch';

const hubLog = createLogger({ name: 'pubsub-hub', now: wallClock.now });

type HubMetricsAggregator = ReturnType<typeof createMetricsAggregator>;
type RoomAuthorityStore = ReturnType<typeof createRoomAuthorityStore>;
type HubHost = InstanceType<ReturnType<typeof createHubDurableObjectClass>>;
type MuxStorage = HubDurableObjectState & {
  readonly waitUntil?: (promise: Promise<unknown>) => void;
};

export type PubSubHubOptions = {
  readonly flags?: FeatureFlagRegistry;
};

function readUpgradeToken(request: Request): string | undefined {
  const header = request.headers.get('Authorization');
  if (header !== null && header.startsWith('Bearer ')) {
    const trimmed = header.slice('Bearer '.length).trim();
    if (trimmed.length > 0) return trimmed;
  }
  try {
    const param = new URL(request.url).searchParams.get('token')?.trim() ?? '';
    return param.length > 0 ? param : undefined;
  } catch {
    return undefined;
  }
}

export function sanitizeMuxUpgradeRequest(
  request: Request,
  env: ApiWorkerEnv,
  flags: FeatureFlagRegistry = FEATURE_FLAGS
): Request {
  const hasMuxHeader =
    request.headers.has(HUB_MUX_HEADER) ||
    request.headers.has(HUB_MUX_IDENTITY_HEADER);
  if (!hasMuxHeader) return request;
  const identity = decodeHubMuxIdentity(
    request.headers.get(HUB_MUX_IDENTITY_HEADER)
  );
  if (isMuxEnabledForSubject(identity, readFeatureFlagOverrides(env), flags)) {
    return request;
  }
  const headers = new Headers(request.headers);
  headers.delete(HUB_MUX_HEADER);
  headers.delete(HUB_MUX_IDENTITY_HEADER);
  return new Request(request.url, { method: request.method, headers });
}

export class PubSubHub {
  private readonly ctx: MuxStorage;
  private readonly env: ApiWorkerEnv;
  private readonly flags: FeatureFlagRegistry;
  private readonly muxTokens: MuxTokenStore;
  private hubHostPromise: Promise<HubHost> | undefined;
  private muxExecutorPromise: Promise<HubMuxHandler> | undefined;
  private metricsAggregator: HubMetricsAggregator | undefined;
  private telemetryBatcher: HubTelemetryBatcher | undefined;
  private roomAuthority: RoomAuthorityStore | undefined;

  constructor(
    ctx: MuxStorage,
    env: ApiWorkerEnv = {},
    options: PubSubHubOptions = {}
  ) {
    crash(ctx !== null && ctx !== undefined, 'pubsub hub durable object state');
    crash(env !== null && env !== undefined, 'pubsub hub env');
    crash(options !== null && options !== undefined, 'pubsub hub options');
    this.ctx = ctx;
    this.env = env;
    this.flags = options.flags ?? FEATURE_FLAGS;
    this.muxTokens = new MuxTokenStore(ctx);
  }

  private isMuxEnabledFor(identity: HubMuxIdentity): boolean {
    return isMuxEnabledForSubject(
      identity,
      readFeatureFlagOverrides(this.env),
      this.flags
    );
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
          onMuxOpen: (connId, _identity, request) => {
            this.muxTokens.open(connId, readUpgradeToken(request));
          },
          onMuxClose: (connId) => {
            this.muxTokens.close(connId);
          },
        });
        return new BasePubSubHub(ctx);
      })
      .catch((error: unknown) => {
        this.hubHostPromise = undefined;
        throw error;
      });
    return this.hubHostPromise;
  }

  private async loadMuxExecutor(): Promise<HubMuxHandler> {
    const [
      { ensureProductRuntime },
      {
        createAppMuxHandler,
        resolveServerPubSubGrants,
        toHonoExecutionContext,
        verifyServerSession,
        ingestBrowserTelemetrySample,
      },
    ] = await Promise.all([
      import('./product-server'),
      import('./product-server-mount'),
    ]);
    const honoCtx = toHonoExecutionContext({
      waitUntil: (promise) => this.waitInBackground(promise),
      passThroughOnException: () => undefined,
    });
    return createAppMuxHandler({
      reserveOpponentSearch: true,
      isEnabledFor: (identity) => this.isMuxEnabledFor(identity),
      tokenFor: (connId) => this.muxTokens.get(connId),
      setToken: (connId, token) => this.muxTokens.set(connId, token),
      deleteToken: (connId) => this.muxTokens.delete(connId),
      onWarn: (message, details) => hubLog.warn(message, details),
      dispatch: async (request) => {
        const runtime = await ensureProductRuntime(this.env);
        if (runtime === null) return new Response(null, { status: 503 });
        const run = () => runtime.app.fetch(request, this.env, honoCtx);
        if (this.ctx.id === undefined) return run();
        const selfId = this.ctx.id;
        return withLocalHubDispatch(
          {
            id: selfId,
            fetch: async (hubRequest) =>
              (await this.getHubHost()).fetch(hubRequest),
          },
          run
        );
      },
      verifySession: async (identity, token) => {
        const runtime = await ensureProductRuntime(this.env);
        return runtime === null
          ? { kind: 'revoked', reason: 'session_revoked', epoch: 0 }
          : verifyServerSession(runtime.app, identity, token);
      },
      refreshGrants: async (identity, token) => {
        const runtime = await ensureProductRuntime(this.env);
        return runtime === null
          ? { kind: 'retry' }
          : resolveServerPubSubGrants(runtime.app, identity, token);
      },
      ingestTelemetry: async (signal, payload) => {
        const runtime = await ensureProductRuntime(this.env);
        return runtime === null
          ? 503
          : ingestBrowserTelemetrySample({
              env: runtime.telemetryEnv,
              signal,
              payload,
            });
      },
    });
  }

  private waitInBackground(promise: Promise<unknown>): void {
    if (typeof this.ctx.waitUntil === 'function') {
      this.ctx.waitUntil(promise);
      return;
    }
    void promise.catch((error: unknown) =>
      hubLog.warn('hub mux background work failed', { error: String(error) })
    );
  }

  private getMuxExecutor(): Promise<HubMuxHandler> {
    crash(
      this.env !== null && this.env !== undefined,
      'pubsub hub env for mux'
    );
    this.muxExecutorPromise ??= this.loadMuxExecutor().catch(
      (error: unknown) => {
        this.muxExecutorPromise = undefined;
        throw error;
      }
    );
    return this.muxExecutorPromise;
  }

  private muxHandler(): HubMuxHandler | undefined {
    if (isMuxFlagKilled(readFeatureFlagOverrides(this.env), this.flags)) {
      return undefined;
    }
    return {
      requestNames: [RESERVE_OPPONENT_SEARCH],
      syncQuery: async (identity, request, connId) =>
        this.isMuxEnabledFor(identity)
          ? (await this.getMuxExecutor()).syncQuery(identity, request, connId)
          : { kind: 'http', reason: 'busy' },
      syncMutate: async (identity, request, connId) =>
        this.isMuxEnabledFor(identity)
          ? (await this.getMuxExecutor()).syncMutate(identity, request, connId)
          : { kind: 'http', reason: 'busy' },
      obsBeat: async (identity, request, connId) =>
        this.isMuxEnabledFor(identity)
          ? (await this.getMuxExecutor()).obsBeat(identity, request, connId)
          : { kind: 'ok' },
      obsEnd: async (identity, connId) =>
        this.isMuxEnabledFor(identity)
          ? (await this.getMuxExecutor()).obsEnd(identity, connId)
          : { kind: 'ok' },
      obsTelemetry: async (identity, request, connId) =>
        this.isMuxEnabledFor(identity)
          ? (await this.getMuxExecutor()).obsTelemetry(
              identity,
              request,
              connId
            )
          : { kind: 'ok' },
      authRebind: async (identity, token, connId) =>
        (await this.getMuxExecutor()).authRebind(identity, token, connId),
      refreshGrants: async (identity, connId) => {
        if (!this.isMuxEnabledFor(identity)) return { kind: 'retry' };
        const executor = await this.getMuxExecutor();
        return executor.refreshGrants === undefined
          ? { kind: 'retry' }
          : executor.refreshGrants(identity, connId);
      },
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

  private async getAggregator(): Promise<HubMetricsAggregator> {
    const { storage } = this.ctx;
    crash(
      storage !== null && storage !== undefined,
      'pubsub hub storage for metrics'
    );
    const args = this.hubTelemetryArgs(storage);
    this.metricsAggregator ??= createMetricsAggregator(hubMetricsOptions(args));
    return this.metricsAggregator;
  }

  private async getTelemetryBatcher(): Promise<HubTelemetryBatcher> {
    const { storage } = this.ctx;
    crash(
      storage !== null && storage !== undefined,
      'pubsub hub storage for telemetry'
    );
    const args = this.hubTelemetryArgs(storage);
    this.telemetryBatcher ??= createHubTelemetryBatcher(args);
    return this.telemetryBatcher;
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
    return (await this.getHubHost()).fetch(
      sanitizeMuxUpgradeRequest(request, this.env, this.flags)
    );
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
