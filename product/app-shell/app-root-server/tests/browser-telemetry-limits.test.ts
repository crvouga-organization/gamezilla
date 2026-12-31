import { expect, test } from 'bun:test';
import {
  type BrowserTelemetryEnv,
  mountBrowserTelemetryIngress,
} from '@product/app-root-server/browser-telemetry-ingress';
import { resolveWebClientOrigin } from '@product/app-root-shared/web-client-origin';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import type { AuthContext } from '@product/auth-shared/types';
import { brandOrigin } from '@product/product-identity-shared/brand-hosts';
import { Hono } from 'hono';

const SERVER_URL = brandOrigin('api');
const WEB_ORIGIN = resolveWebClientOrigin(SERVER_URL);
const LOG_BODY = JSON.stringify({
  resourceLogs: [
    {
      scopeLogs: [
        {
          logRecords: [{ eventName: 'app.health.sample' }],
        },
      ],
    },
  ],
});

function createTestEnv(): BrowserTelemetryEnv {
  return {
    protection: 'production',
    serverUrl: SERVER_URL,
    observabilityEnvironment: 'prd',
    telemetryExport: {
      urls: {
        traces: 'https://collector.example/v1/traces',
        logs: 'https://collector.example/v1/logs',
        metrics: 'https://collector.example/v1/metrics',
      },
      fetch: async () => new Response(null, { status: 200 }),
    },
    now: () => 1_750_000_000_000,
    fetch: async () => new Response(null, { status: 500 }),
  };
}

function createApp() {
  const app = new Hono<ApiHonoEnv<AuthContext>>();
  mountBrowserTelemetryIngress(app, createTestEnv());
  return app;
}

async function postLog(
  app: Hono<ApiHonoEnv<AuthContext>>,
  headers: Record<string, string>,
  body: string
): Promise<number> {
  return (
    await app.request('/observability/v1/logs', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
    })
  ).status;
}

test('browser telemetry rejects cross-site web fetch metadata, empty bodies, and bad content-length', async () => {
  const app = createApp();
  expect(
    await postLog(
      app,
      { origin: WEB_ORIGIN, 'sec-fetch-site': 'cross-site' },
      LOG_BODY
    )
  ).toBe(403);
  expect(
    await postLog(
      app,
      { origin: WEB_ORIGIN, 'sec-fetch-site': 'same-site' },
      LOG_BODY
    )
  ).toBe(200);
  expect(await postLog(app, { origin: WEB_ORIGIN }, '')).toBe(422);
  expect(
    await postLog(app, { origin: WEB_ORIGIN, 'content-length': '-1' }, LOG_BODY)
  ).toBe(413);
});

test('browser telemetry does not shard rate limits by spoofed Origin', async () => {
  const app = createApp();
  const origins = [WEB_ORIGIN, 'https://localhost', 'capacitor://localhost'];
  for (let i = 0; i < 120; i += 1) {
    const origin = origins[i % origins.length] ?? WEB_ORIGIN;
    expect(await postLog(app, { origin }, LOG_BODY)).toBe(200);
  }
  expect(
    await postLog(app, { origin: 'capacitor://localhost' }, LOG_BODY)
  ).toBe(429);
});

test('browser telemetry enforces a global per-isolate byte budget across rotating IPs', async () => {
  const app = createApp();
  const pad = 'x'.repeat(500 * 1024);
  const largeValidLog = JSON.stringify({
    resourceLogs: [
      {
        scopeLogs: [
          {
            logRecords: [
              { eventName: 'app.health.sample', body: { stringValue: pad } },
            ],
          },
        ],
      },
    ],
  });
  let accepted = 0;
  let throttled = 0;
  for (let i = 0; i < 20; i += 1) {
    const status = await postLog(
      app,
      { origin: WEB_ORIGIN, 'cf-connecting-ip': `198.51.100.${String(i)}` },
      largeValidLog
    );
    if (status === 200) accepted += 1;
    if (status === 429) throttled += 1;
  }
  expect(accepted).toBeGreaterThan(0);
  expect(accepted).toBeLessThan(20);
  expect(throttled).toBeGreaterThan(0);
});

test('browser telemetry enforces edge limiter with non-PII keys and fails open on errors', async () => {
  const app = createApp();
  const seenKeys: string[] = [];
  const ip = '203.0.113.99';
  const denied = await app.request(
    '/observability/v1/logs',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: WEB_ORIGIN,
        'cf-connecting-ip': ip,
      },
      body: LOG_BODY,
    },
    {
      TELEMETRY_LIMITER: {
        limit: ({ key }: { readonly key: string }) => {
          seenKeys.push(key);
          return Promise.resolve({ success: false });
        },
      },
    }
  );
  expect(denied.status).toBe(429);
  expect(denied.headers.get('retry-after')).toBe('60');
  expect(await denied.json()).toEqual({ error: 'observability_rate_limited' });
  expect(seenKeys).toHaveLength(1);
  expect(seenKeys[0]).toMatch(/^telemetry:logs:[0-9a-f]{32}$/);
  expect(seenKeys[0]).not.toContain(ip);

  const allowed = await app.request(
    '/observability/v1/logs',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: WEB_ORIGIN,
        'cf-connecting-ip': ip,
      },
      body: LOG_BODY,
    },
    {
      TELEMETRY_LIMITER: {
        limit: () => Promise.reject(new Error('limiter unavailable')),
      },
    }
  );
  expect(allowed.status).toBe(200);
});
