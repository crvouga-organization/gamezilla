import { serviceName } from '@product/identity-shared/technical-names';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { createNodeTelemetry } from '@platform/observability-server/node-node';
import { ATTR } from '@platform/observability-shared/attributes';
import { serializeTraceContext } from '@platform/observability-shared/correlation';
import { deploymentTelemetryEnvironment } from '@platform/observability-shared/deployment-environment';
import { otlpAuthorization } from '@platform/observability-shared/otlp-auth';
import { withSpan } from '@platform/observability-shared/span';
import type {
  TelemetryOptions,
  TelemetryRuntime,
} from '@platform/observability-runtime-shared/options';

export function syntheticPopulationTelemetry(
  env: Readonly<Record<string, string | undefined>>,
  exporter?: TelemetryOptions['exporter']
): TelemetryRuntime {
  const url = env['OBSERVABILITY_COLLECTOR_URL']?.trim();
  if (env['OBSERVABILITY_ENABLED'] === '0' || (!url && exporter === undefined))
    return {
      forceFlush: () => Promise.resolve(),
      shutdown: () => Promise.resolve(),
    };
  const authorization = otlpAuthorization({
    user: env['OBSERVABILITY_COLLECTOR_USER'],
    token: env['OBSERVABILITY_COLLECTOR_TOKEN'],
  });
  const version = env['DEPLOYMENT_VERSION'] ?? 'local';
  return createNodeTelemetry({
    serviceName: serviceName('synthetic-population-worker'),
    serviceVersion: version,
    buildSha: version,
    environment: deploymentTelemetryEnvironment(env['DEPLOYMENT_ENVIRONMENT']),
    ...(url === undefined ? {} : { otlpUrl: url }),
    ...(exporter === undefined ? {} : { exporter }),
    ...(authorization === undefined
      ? {}
      : { otlpHeaders: { Authorization: authorization } }),
  });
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
