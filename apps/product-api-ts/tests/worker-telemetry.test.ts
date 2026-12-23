import { expect, test } from 'bun:test';
import {
  deployedMetricsAggregate,
  isDeployed,
  ROOM_SERVICE_NAME,
  telemetryIsDisabled,
  traceSampleRatioForEnv,
} from '@apps/product-api-ts/telemetry-config';
import {
  telemetryEndpointOptions,
  telemetrySink,
  traceBugReportRequest,
} from '@apps/product-api-ts/worker-telemetry';
import { SERVER_SERVICE_NAME } from '@libs/observability-shared-ts/service-names';
import { OTLP_ARCHIVE_URLS } from '@pkgs/observability-archive-shared-ts/otlp-archive-sink';

const ARCHIVE_SETTINGS = {
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_BUCKET: 'objects',
  S3_ENDPOINT: 'https://objects.example',
  S3_REGION: 'auto',
};
const http = { fetch: async () => new Response(null, { status: 500 }) };
const createId = () => 'id-1';

test('the API and the room server have distinct service names, so their telemetry stays apart', () => {
  expect(ROOM_SERVICE_NAME).not.toBe(SERVER_SERVICE_NAME);
});

test('a deployed Worker exports into the telemetry archive and a local one to the local OTLP endpoint', () => {
  const deployed = {
    DEPLOYMENT_PROTECTION: 'production',
    DEPLOYMENT_ENVIRONMENT: 'prd',
    ...ARCHIVE_SETTINGS,
  };
  expect(isDeployed(deployed)).toBe(true);
  expect(telemetrySink(deployed, http, createId)?.urls).toEqual(
    OTLP_ARCHIVE_URLS
  );
  expect(
    telemetrySink(
      { ...deployed, OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318' },
      http,
      createId
    )?.urls
  ).toEqual(OTLP_ARCHIVE_URLS);
  expect(
    telemetrySink({ DEPLOYMENT_PROTECTION: 'production' }, http, createId)
  ).toBeUndefined();
  expect(
    telemetrySink(
      { OTEL_EXPORTER_OTLP_ENDPOINT: ' http://127.0.0.1:4318/ ' },
      http,
      createId
    )?.urls
  ).toEqual({
    traces: 'http://127.0.0.1:4318/v1/traces',
    logs: 'http://127.0.0.1:4318/v1/logs',
    metrics: 'http://127.0.0.1:4318/v1/metrics',
  });
  expect(
    telemetrySink({ ...ARCHIVE_SETTINGS }, http, createId)
  ).toBeUndefined();
  expect(
    telemetrySink({ ...deployed, OBSERVABILITY_ENABLED: '0' }, http, createId)
  ).toBeUndefined();
});

test('local telemetry is off without a local OTLP endpoint; deployed telemetry keeps its trail records', () => {
  expect(telemetryIsDisabled({})).toBe(true);
  expect(
    telemetryIsDisabled({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:1' })
  ).toBe(false);
  expect(telemetryIsDisabled({ DEPLOYMENT_PROTECTION: 'production' })).toBe(
    false
  );
  expect(
    telemetryIsDisabled({
      DEPLOYMENT_PROTECTION: 'production',
      OBSERVABILITY_ENABLED: '0',
    })
  ).toBe(true);
});

test('deployedMetricsAggregate requires deployment, the telemetry archive, and PUBSUB_HUB binding', () => {
  const hub = {
    idFromName: () => ({}),
    get: () => ({ fetch: async () => new Response(null, { status: 204 }) }),
  };
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: 'production',
      ...ARCHIVE_SETTINGS,
      PUBSUB_HUB: hub,
    })
  ).toBe(hub);
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: 'production',
      PUBSUB_HUB: hub,
    })
  ).toBeUndefined();
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: '',
      ...ARCHIVE_SETTINGS,
      PUBSUB_HUB: hub,
    })
  ).toBeUndefined();
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: 'production',
      OBSERVABILITY_ENABLED: '0',
      ...ARCHIVE_SETTINGS,
      PUBSUB_HUB: hub,
    })
  ).toBeUndefined();
});

test('traceBugReportRequest executes handler and returns response', async () => {
  const req = new Request('https://api.example/api/bug-report', {
    method: 'POST',
  });
  const ok = await traceBugReportRequest(req, async () =>
    Response.json({ id: '1' }, { status: 201 })
  );
  expect(ok.status).toBe(201);
  const err = await traceBugReportRequest(
    req,
    async () => new Response(null, { status: 503 })
  );
  expect(err.status).toBe(503);
});

test('traceSampleRatioForEnv samples 0.1% in production and 100% elsewhere', () => {
  expect(traceSampleRatioForEnv({ DEPLOYMENT_PROTECTION: 'production' })).toBe(
    0.001
  );
  expect(traceSampleRatioForEnv({ DEPLOYMENT_PROTECTION: 'standard' })).toBe(1);
  expect(traceSampleRatioForEnv({})).toBe(1);
});

test('ingestBrowserMetrics skips DO fetch when there are zero metric points', async () => {
  let fetches = 0;
  const hub = {
    idFromName: () => ({}),
    get: () => ({
      fetch: async () => {
        fetches += 1;
        return new Response(null, { status: 204 });
      },
    }),
  };
  const { ingestBrowserMetrics } = telemetryEndpointOptions(
    {
      DEPLOYMENT_PROTECTION: 'production',
      ...ARCHIVE_SETTINGS,
      PUBSUB_HUB: hub,
    },
    http,
    createId
  );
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
