import { expect, test } from 'bun:test';
import {
  collector,
  deployedMetricsAggregate,
  isDeployed,
  localMetricsCollector,
  ROOM_SERVICE_NAME,
} from '@apps/product-api-ts/telemetry-config';
import { traceBugReportRequest } from '@apps/product-api-ts/worker-telemetry';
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
      fetch: async () => new Response(null, { status: 204 }),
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
