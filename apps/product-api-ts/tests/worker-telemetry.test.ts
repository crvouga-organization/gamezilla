import { expect, test } from 'bun:test';
import {
  collector,
  deployedMetricsAggregate,
  isDeployed,
  localMetricsCollector,
  ROOM_SERVICE_NAME,
} from '@apps/product-api-ts/telemetry-config';
import {
  telemetryEndpointOptions,
  traceBugReportRequest,
  traceSampleRatioForEnv,
} from '@apps/product-api-ts/worker-telemetry';
import { SERVER_SERVICE_NAME } from '@libs/observability-shared-ts/service-names';

const METRICS_URL = 'https://metrics.example/v1/metrics';
const TRACES_URL = 'https://traces.example/v1/traces';

test('the API and the room server have distinct service names, so their telemetry stays apart', () => {
  expect(ROOM_SERVICE_NAME).not.toBe(SERVER_SERVICE_NAME);
});

test('a deployed Worker sends spans and logs to its collector, and its runtime metrics only locally', () => {
  const deployed = { DEPLOYMENT_PROTECTION: 'production' };
  expect(isDeployed(deployed)).toBe(true);
  expect(collector(deployed, ` ${TRACES_URL} `)).toBe(TRACES_URL);
  expect(localMetricsCollector(deployed, METRICS_URL)).toBeUndefined();
  expect(localMetricsCollector({}, ` ${METRICS_URL} `)).toBe(METRICS_URL);
  expect(collector({ OBSERVABILITY_ENABLED: '0' }, TRACES_URL)).toBe(undefined);
  expect(collector({}, '  ')).toBeUndefined();
});

test('deployedMetricsAggregate requires deployment, metrics collector url, and PUBSUB_HUB binding', () => {
  const hub = {
    idFromName: () => ({}),
    get: () => ({
      fetch: () => Promise.resolve(new Response(null, { status: 204 })),
    }),
  };
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: 'production',
      OBSERVABILITY_METRICS_URL: 'https://otlp.example/v1/metrics',
      PUBSUB_HUB: hub,
    })
  ).toBe(hub);
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: '',
      OBSERVABILITY_METRICS_URL: 'https://otlp.example/v1/metrics',
      PUBSUB_HUB: hub,
    })
  ).toBeUndefined();
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: 'production',
      OBSERVABILITY_ENABLED: '0',
      OBSERVABILITY_METRICS_URL: 'https://otlp.example/v1/metrics',
      PUBSUB_HUB: hub,
    })
  ).toBeUndefined();
});

test('traceBugReportRequest executes handler and returns response', async () => {
  const req = new Request('https://api.example/api/bug-report', {
    method: 'POST',
  });
  const ok = await traceBugReportRequest(
    req,
    () =>
      new Promise((resolve) => {
        resolve(Response.json({ id: '1' }, { status: 201 }));
      })
  );
  expect(ok.status).toBe(201);
  const err = await traceBugReportRequest(
    req,
    () =>
      new Promise((resolve) => {
        resolve(new Response(null, { status: 503 }));
      })
  );
  expect(err.status).toBe(503);
});

test('traceSampleRatioForEnv samples 0.1% in production and 100% elsewhere', () => {
  expect(traceSampleRatioForEnv({ DEPLOYMENT_ENVIRONMENT: 'production' })).toBe(
    0.001
  );
  expect(traceSampleRatioForEnv({ DEPLOYMENT_ENVIRONMENT: 'staging' })).toBe(1);
  expect(traceSampleRatioForEnv({})).toBe(1);
});

test('ingestBrowserMetrics skips DO fetch when there are zero metric points', async () => {
  let fetches = 0;
  const hub = {
    idFromName: () => ({}),
    get: () => ({
      fetch: () => {
        fetches += 1;
        return Promise.resolve(new Response(null, { status: 204 }));
      },
    }),
  };
  const { ingestBrowserMetrics } = telemetryEndpointOptions({
    DEPLOYMENT_PROTECTION: 'production',
    OBSERVABILITY_METRICS_URL: METRICS_URL,
    PUBSUB_HUB: hub,
  });
  expect(ingestBrowserMetrics).toBeDefined();
  const encoder = new TextEncoder();
  const emptyPayload = encoder.encode(
    JSON.stringify({
      resourceMetrics: [
        {
          scopeMetrics: [{ metrics: [{ name: 'x', sum: { dataPoints: [] } }] }],
        },
      ],
    })
  ).buffer;
  const emptyRes = await ingestBrowserMetrics?.(emptyPayload);
  expect(emptyRes?.status).toBe(204);
  expect(fetches).toBe(0);

  const nonEmptyPayload = encoder.encode(
    JSON.stringify({
      resourceMetrics: [
        {
          scopeMetrics: [
            { metrics: [{ name: 'x', sum: { dataPoints: [{ asInt: 1 }] } }] },
          ],
        },
      ],
    })
  ).buffer;
  const nonEmptyRes = await ingestBrowserMetrics?.(nonEmptyPayload);
  expect(nonEmptyRes?.status).toBe(204);
  expect(fetches).toBe(1);
});
