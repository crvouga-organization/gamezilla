import { crash } from '@platform/assert-shared/crash';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import type { HttpClient } from '@platform/http-client-shared/types';
import { createTelemetryBatcher } from '@platform/observability-archive-shared/archive-batcher';
import {
  createOtlpArchiveHttp,
  OTLP_ARCHIVE_URLS,
} from '@platform/observability-archive-shared/otlp-archive-sink';
import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';
import { deploymentTelemetryEnvironment } from '@platform/observability-shared/deployment-environment';
import type { HubDurableObjectState } from '@platform/pubsub-websocket-server/durable-object-hub';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { SERVER_SERVICE_NAME } from '@product/infra-observability-shared/service-names';
import { deployedTelemetryArchive } from './telemetry-config';

const TELEMETRY_WRITE_TIMEOUT_MS = 8_000;

export type HubTelemetryArgs = {
  readonly env: ApiWorkerEnv;
  readonly storage: NonNullable<HubDurableObjectState['storage']>;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly http: HttpClient;
  readonly createId: () => string;
  readonly onWarn: (
    message: string,
    details: Readonly<Record<string, unknown>>
  ) => void;
};

export type HubTelemetryBatcher = ReturnType<typeof createTelemetryBatcher>;

export function hubMetricsOptions(args: HubTelemetryArgs) {
  const { env, storage, clock, timers, http, createId, onWarn } = args;
  const store = deployedTelemetryArchive(env, http);
  const environment = deploymentTelemetryEnvironment(
    env.DEPLOYMENT_ENVIRONMENT
  );
  const shared = {
    storage,
    defaultServiceName: SERVER_SERVICE_NAME,
    environment,
    clock,
    timers,
    onWarn,
  };
  if (store === null) return { ...shared, metricsUrl: undefined, http };
  return {
    ...shared,
    metricsUrl: OTLP_ARCHIVE_URLS.metrics,
    http: createOtlpArchiveHttp({
      store,
      environment,
      now: clock.now,
      id: createId,
    }),
  };
}

export function createHubTelemetryBatcher(
  args: HubTelemetryArgs
): HubTelemetryBatcher {
  const { env, storage, clock, timers, http, createId, onWarn } = args;
  const store = deployedTelemetryArchive(env, {
    fetch: createDeadlineFetch({
      fetch: http.fetch,
      timers,
      timeoutMs: TELEMETRY_WRITE_TIMEOUT_MS,
    }),
  });
  crash(store !== null, 'telemetry batches need the telemetry archive');
  const environment = deploymentTelemetryEnvironment(
    env.DEPLOYMENT_ENVIRONMENT
  );
  return createTelemetryBatcher({
    storage,
    write: async (document) => {
      await writeTelemetryDocument(store, { environment, ...document });
    },
    now: clock.now,
    timers,
    createId,
    onWarn,
  });
}
