import { expect, test } from 'bun:test';
import {
  type BrowserTelemetryEnv,
  mountBrowserTelemetryIngress,
} from '@libs/app-root-server-ts/browser-telemetry-ingress';
import { resolveWebClientOrigin } from '@libs/app-root-shared-ts/web-client-origin';
import type { ApiHonoEnv } from '@libs/auth-shared-ts/api-hono-env';
import type { AuthContext } from '@libs/auth-shared-ts/types';
import { brandOrigin } from '@libs/product-identity-shared-ts/brand-hosts';
import { serviceName } from '@libs/product-identity-shared-ts/technical-names';
import { HttpResponseScope } from '@pkgs/http-client-shared-ts/response-scope';
import { readUtf8 } from '@pkgs/object-store-root-shared-ts/helpers';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import {
  createOtlpArchiveHttp,
  OTLP_ARCHIVE_URLS,
} from '@pkgs/observability-archive-shared-ts/otlp-archive-sink';
import { Hono } from 'hono';

type TelemetryCall = {
  url: string;
  payload: unknown;
};

const SERVER_URL = brandOrigin('api');
const COLLECTOR_URLS = {
  traces: 'https://collector.example/v1/traces',
  logs: 'https://collector.example/v1/logs',
  metrics: 'https://collector.example/v1/metrics',
};

const LOG_BODY = JSON.stringify({
  resourceLogs: [
    {
      scopeLogs: [
        {
          logRecords: [
            {
              eventName: 'membership.payment.reconciled',
              body: { stringValue: 'sensitive content' },
              attributes: [
                {
                  key: 'app.log.message',
                  value: { stringValue: 'Bearer exposed' },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

function productionEnv(calls: TelemetryCall[]): BrowserTelemetryEnv {
  return {
    protection: 'production',
    serverUrl: SERVER_URL,
    observabilityEnvironment: 'prd',
    telemetryExport: {
      urls: COLLECTOR_URLS,
      async fetch(input, init) {
        calls.push({
          url: String(input),
          payload: await new Response(init?.body).json(),
        });
        return new Response(null, { status: 200 });
      },
    },
    now: () => 1_750_000_000_000,
    fetch: async () => new Response(null, { status: 500 }),
  };
}

async function postStatus(
  app: Hono<ApiHonoEnv<AuthContext>>,
  path: string,
  headers: Record<string, string>,
  body: string
): Promise<number> {
  return (await app.request(path, { method: 'POST', headers, body })).status;
}

test('browser diagnostics go only to the configured telemetry export after privacy filtering', async () => {
  const calls: TelemetryCall[] = [];
  const app = new Hono<ApiHonoEnv<AuthContext>>();
  mountBrowserTelemetryIngress(app, productionEnv(calls));
  const headers = {
    origin: resolveWebClientOrigin(SERVER_URL),
    'content-type': 'application/json',
  };
  expect(
    await postStatus(app, '/observability/v1/logs', headers, LOG_BODY)
  ).toBe(200);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url).toBe(COLLECTOR_URLS.logs);
  const serialized = JSON.stringify(calls[0]?.payload);
  expect(serialized).toContain(serviceName('client'));
  expect(serialized).toContain('[redacted]');
  expect(serialized).not.toContain('sensitive content');
  expect(serialized).not.toContain('membership.payment');
  expect(
    await postStatus(
      app,
      '/observability/v1/logs',
      { ...headers, origin: 'https://foreign.example' },
      LOG_BODY
    )
  ).toBe(403);
  expect(await postStatus(app, '/observability/v1/logs', headers, '{}')).toBe(
    422
  );
  expect(calls).toHaveLength(1);
});

test.each([200, 503])(
  'browser telemetry proxy releases HTTP %i acknowledgements',
  async (status) => {
    let canceled = false;
    const http = new HttpResponseScope({
      fetch: async () =>
        new Response(
          new ReadableStream({
            cancel() {
              canceled = true;
            },
          }),
          { status }
        ),
    });
    const app = new Hono<ApiHonoEnv<AuthContext>>();
    mountBrowserTelemetryIngress(app, {
      protection: 'standard',
      serverUrl: null,
      telemetryExport: {
        urls: COLLECTOR_URLS,
        fetch: (input, init) => http.fetch(input, init),
      },
      now: () => 1_750_000_000_000,
      fetch: async () => new Response(null, { status: 500 }),
    });
    const response = await app.request('/observability/v1/traces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(response.status).toBe(status);
    expect(canceled).toBe(true);
    await http.finish();
  }
);

function spanPayload(span: { traceId: string; spanId: string; name: string }) {
  return JSON.stringify({
    resourceSpans: [
      {
        resource: {
          attributes: [
            {
              key: 'service.name',
              value: { stringValue: serviceName('server') },
            },
            {
              key: 'deployment.environment.name',
              value: { stringValue: 'prod' },
            },
            { key: 'service.version', value: { stringValue: '1.2.3' } },
          ],
        },
        scopeSpans: [{ spans: [span] }],
      },
    ],
  });
}

test('browser spans are stated in the deployment that served them, whatever the page claims', async () => {
  // regression: browser-traces-claim-their-own-environment
  const calls: unknown[] = [];
  const app = new Hono<ApiHonoEnv<AuthContext>>();
  mountBrowserTelemetryIngress(app, {
    protection: 'standard',
    serverUrl: null,
    observabilityEnvironment: 'dev',
    telemetryExport: {
      urls: COLLECTOR_URLS,
      async fetch(_input, init) {
        calls.push(await new Response(init?.body).json());
        return new Response(null, { status: 200 });
      },
    },
    now: () => 1_750_000_000_000,
    fetch: async () => new Response(null, { status: 500 }),
  });
  const span = { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), name: 'GET' };
  const response = await app.request('/observability/v1/traces', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: spanPayload(span),
  });
  expect(response.status).toBe(200);
  expect(calls[0]).toMatchObject({
    resourceSpans: [
      {
        resource: {
          attributes: expect.arrayContaining([
            {
              key: 'deployment.environment.name',
              value: { stringValue: 'dev' },
            },
            {
              key: 'service.name',
              value: { stringValue: serviceName('client') },
            },
            { key: 'service.version', value: { stringValue: '1.2.3' } },
          ]),
        },
        scopeSpans: [{ spans: [span] }],
      },
    ],
  });
  expect(calls[0]).not.toMatchObject({
    resourceSpans: [
      {
        resource: {
          attributes: expect.arrayContaining([
            {
              key: 'deployment.environment.name',
              value: { stringValue: 'prod' },
            },
          ]),
        },
      },
    ],
  });
});

test('without a telemetry export the browser is told observability is unavailable', async () => {
  const app = new Hono<ApiHonoEnv<AuthContext>>();
  mountBrowserTelemetryIngress(app, {
    protection: 'standard',
    serverUrl: null,
    now: () => 1_750_000_000_000,
    fetch: async () => new Response(null, { status: 500 }),
  });
  expect(
    await postStatus(
      app,
      '/observability/v1/logs',
      { 'content-type': 'application/json' },
      LOG_BODY
    )
  ).toBe(503);
});

test('deployed browser diagnostics land in the telemetry archive under the serving environment', async () => {
  const store = new ObjectStoreImplInMemory();
  const app = new Hono<ApiHonoEnv<AuthContext>>();
  mountBrowserTelemetryIngress(app, {
    protection: 'standard',
    serverUrl: null,
    observabilityEnvironment: 'prd',
    telemetryExport: {
      urls: OTLP_ARCHIVE_URLS,
      fetch: createOtlpArchiveHttp({
        store,
        environment: 'prd',
        now: () => 1_750_000_000_000,
        id: () => 'browser-1',
      }).fetch,
    },
    now: () => 1_750_000_000_000,
    fetch: async () => new Response(null, { status: 500 }),
  });
  expect(
    await postStatus(
      app,
      '/observability/v1/logs',
      { 'content-type': 'application/json' },
      LOG_BODY
    )
  ).toBe(200);
  const keys = await store.listKeys('telemetry/prd/logs/');
  expect(keys).toEqual([
    'telemetry/prd/logs/2025/06/15/15/1750000000000-browser-1.json',
  ]);
  const archived = await readUtf8(store, keys[0] ?? '');
  expect(archived).toContain(serviceName('client'));
  expect(archived).not.toContain('sensitive content');
});

const BROWSER_METRICS_PAYLOAD = JSON.stringify({
  resourceMetrics: [
    {
      resource: {
        attributes: [
          {
            key: 'service.instance.id',
            value: { stringValue: '11111111-1111-4111-8111-111111111111' },
          },
        ],
      },
      scopeMetrics: [
        {
          metrics: [
            {
              name: 'sync.work.outcomes',
              unit: '{outcome}',
              sum: {
                aggregationTemporality: 2,
                isMonotonic: true,
                dataPoints: [],
              },
            },
          ],
        },
      ],
    },
  ],
});

function buildBrowserMetricsEnv(ingested: ArrayBuffer[]): BrowserTelemetryEnv {
  return {
    serverUrl: 'https://api.example.com',
    protection: 'production',
    fetch: async () => new Response(null, { status: 500 }),
    ingestBrowserMetrics: async (payload) => {
      ingested.push(payload);
      return new Response(null, { status: 204 });
    },
    observabilityEnvironment: 'prd',
    now: () => 1_750_000_000_000,
  };
}

test('browser metrics route through ingestBrowserMetrics when provided and allow mobile origins in production', async () => {
  const ingested: ArrayBuffer[] = [];
  const app = new Hono<ApiHonoEnv<AuthContext>>();
  mountBrowserTelemetryIngress(app, buildBrowserMetricsEnv(ingested));
  const nativeRes = await app.request('/observability/v1/metrics', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'capacitor://localhost',
    },
    body: BROWSER_METRICS_PAYLOAD,
  });
  expect(nativeRes.status).toBe(200);
  expect(ingested).toHaveLength(1);
  const evilRes = await app.request('/observability/v1/metrics', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://evil.example',
    },
    body: BROWSER_METRICS_PAYLOAD,
  });
  expect(evilRes.status).toBe(403);
});

test('browser telemetry rejects protobuf/encoded traces, caps payloads at 512 KB, accepts apex/capacitor origins, and rate limits bursts', async () => {
  const calls: TelemetryCall[] = [];
  const env: BrowserTelemetryEnv = {
    ...productionEnv(calls),
    now: () => 1_750_000_000_000,
  };
  const app = new Hono<ApiHonoEnv<AuthContext>>();
  mountBrowserTelemetryIngress(app, env);

  const webOrigin = resolveWebClientOrigin(SERVER_URL);
  const apexOrigin = webOrigin.replace('://www.', '://');
  for (const allowedOrigin of [
    apexOrigin,
    'https://localhost',
    'capacitor://localhost',
  ]) {
    expect(
      await postStatus(
        app,
        '/observability/v1/logs',
        { origin: allowedOrigin, 'content-type': 'application/json' },
        LOG_BODY
      )
    ).toBe(200);
  }

  expect(
    await postStatus(
      app,
      '/observability/v1/traces',
      { origin: webOrigin, 'content-type': 'application/x-protobuf' },
      'raw'
    )
  ).toBe(415);
  expect(
    await postStatus(
      app,
      '/observability/v1/traces',
      {
        origin: webOrigin,
        'content-type': 'application/json',
        'content-encoding': 'gzip',
      },
      '{}'
    )
  ).toBe(415);
  expect(
    await postStatus(
      app,
      '/observability/v1/logs',
      { origin: webOrigin, 'content-type': 'application/json' },
      'a'.repeat(512 * 1024 + 1)
    )
  ).toBe(413);
});

test('browser telemetry rate limits bursts above threshold per client', async () => {
  const calls: TelemetryCall[] = [];
  const env: BrowserTelemetryEnv = {
    ...productionEnv(calls),
    now: () => 1_750_000_000_000,
  };
  const webOrigin = resolveWebClientOrigin(SERVER_URL);
  const burstApp = new Hono<ApiHonoEnv<AuthContext>>();
  mountBrowserTelemetryIngress(burstApp, env);
  const statuses: number[] = [];
  for (let i = 0; i < 121; i += 1) {
    statuses.push(
      await postStatus(
        burstApp,
        '/observability/v1/logs',
        {
          origin: webOrigin,
          'content-type': 'application/json',
          'cf-connecting-ip': '203.0.113.10',
        },
        LOG_BODY
      )
    );
  }
  expect(statuses.slice(0, 120).every((s) => s === 200)).toBe(true);
  expect(statuses[120]).toBe(429);
});
