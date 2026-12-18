// @io-wall-ok random

import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import { SERVER_SERVICE_NAME } from '@libs/observability-shared-ts/service-names';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import type { createMetricsAggregator } from '@pkgs/observability-root-server-ts/metrics-aggregate-handler';
import {
  METRICS_FLUSH_PATH,
  METRICS_INGEST_PATH,
} from '@pkgs/observability-root-server-ts/metrics-aggregate-paths';
import { deploymentTelemetryEnvironment } from '@pkgs/observability-root-shared-ts/deployment-environment';
import {
  createHubDurableObjectClass,
  type HubDurableObjectState,
} from '@pkgs/pubsub-websocket-server-ts/durable-object-hub';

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

export class PubSubHub {
  private readonly hubHost: InstanceType<typeof BasePubSubHub>;
  private readonly ctx: HubDurableObjectState;
  private readonly env: ApiWorkerEnv;
  private metricsAggregator:
    | ReturnType<typeof createMetricsAggregator>
    | undefined;
  private metricsAggregatorPending:
    | Promise<ReturnType<typeof createMetricsAggregator>>
    | undefined;

  constructor(ctx: HubDurableObjectState, env: ApiWorkerEnv = {}) {
    this.ctx = ctx;
    this.env = env;
    this.hubHost = new BasePubSubHub(ctx);
  }

  private getAggregator(): Promise<ReturnType<typeof createMetricsAggregator>> {
    if (this.metricsAggregator !== undefined)
      return Promise.resolve(this.metricsAggregator);
    this.metricsAggregatorPending ??= import(
      '@pkgs/observability-root-server-ts/metrics-aggregate-handler'
    )
      .then(({ createMetricsAggregator: buildAggregator }) => {
        const aggregator = buildAggregator({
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
        });
        this.metricsAggregator = aggregator;
        return aggregator;
      })
      .catch((error: unknown) => {
        this.metricsAggregatorPending = undefined;
        throw error;
      });
    return this.metricsAggregatorPending;
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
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

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    return this.hubHost.webSocketError(ws, error);
  }
}
