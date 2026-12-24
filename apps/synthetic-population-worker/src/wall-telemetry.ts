import { telemetryArchiveStore } from '@product/app-root-server/telemetry-archive-store';
import { serviceName } from '@product/product-identity-shared/technical-names';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { HttpClient, HttpFetch } from '@platform/http-client-shared/types';
import {
  createOtlpArchiveHttp,
  OTLP_ARCHIVE_URLS,
} from '@platform/observability-archive-shared/otlp-archive-sink';
import { createNodeTelemetry } from '@platform/observability-server/node-node';
import { ATTR } from '@platform/observability-shared/attributes';
import { serializeTraceContext } from '@platform/observability-shared/correlation';
import { deploymentTelemetryEnvironment } from '@platform/observability-shared/deployment-environment';
import { withSpan } from '@platform/observability-shared/span';
import type {
  TelemetryOptions,
  TelemetryRuntime,
} from '@platform/observability-runtime-shared/options';
import { workerExporterOptions } from '@platform/observability-runtime-shared/worker-exporters';

type WorkerEnv = Readonly<Record<string, string | undefined>>;

export type TelemetryTransport = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly http: HttpFetch;
  readonly createId: () => string;
};

export type TelemetryArchive = {
  readonly urls: typeof OTLP_ARCHIVE_URLS;
  readonly http: HttpClient;
};

export function syntheticPopulationArchive(
  env: WorkerEnv,
  transport: TelemetryTransport
): TelemetryArchive | undefined {
  if (env['OBSERVABILITY_ENABLED'] === '0') return undefined;
  const store = telemetryArchiveStore(env, { fetch: transport.http });
  if (store === null) return undefined;
  return {
    urls: OTLP_ARCHIVE_URLS,
    http: createOtlpArchiveHttp({
      store,
      environment: deploymentTelemetryEnvironment(
        env['DEPLOYMENT_ENVIRONMENT']
      ),
      now: transport.clock.now,
      id: transport.createId,
    }),
  };
}

function traceDestination(env: WorkerEnv, output: SyntheticTelemetryOutput) {
  if (output.exporter !== undefined) return { exporter: output.exporter };
  if (output.transport === undefined) return undefined;
  const archive = syntheticPopulationArchive(env, output.transport);
  return archive === undefined
    ? undefined
    : {
        otlpUrl: archive.urls.traces,
        http: archive.http,
        timers: output.transport.timers,
      };
}

export type SyntheticTelemetryOutput = {
  readonly exporter?: TelemetryOptions['exporter'];
  readonly transport?: TelemetryTransport;
};

export function syntheticPopulationTelemetry(
  env: WorkerEnv,
  output: SyntheticTelemetryOutput
): TelemetryRuntime {
  const destination = traceDestination(env, output);
  if (destination === undefined)
    return {
      forceFlush: () => Promise.resolve(),
      shutdown: () => Promise.resolve(),
    };
  const version = env['DEPLOYMENT_VERSION'] ?? 'local';
  return createNodeTelemetry(
    workerExporterOptions({
      serviceName: serviceName('synthetic-population-worker'),
      serviceVersion: version,
      buildSha: version,
      environment: deploymentTelemetryEnvironment(
        env['DEPLOYMENT_ENVIRONMENT']
      ),
      ...destination,
    })
  );
}

export function observedSyntheticPopulationHttp(http: HttpFetch): HttpFetch {
  return (input, init) =>
    withSpan('synthetic_population.http', async (span) => {
      const headers = new Headers(
        input instanceof Request ? input.headers : undefined
      );
      new Headers(init?.headers).forEach((value, key) =>
        headers.set(key, value)
      );
      const traceparent = serializeTraceContext();
      if (traceparent !== undefined) headers.set('traceparent', traceparent);
      span.setAttribute(
        ATTR.HTTP_REQUEST_METHOD,
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      );
      const response = await http(input, { ...init, headers });
      span.setAttribute(ATTR.HTTP_RESPONSE_STATUS_CODE, response.status);
      return response;
    });
}
