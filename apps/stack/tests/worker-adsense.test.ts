import { expect, test } from 'bun:test';
import type { AppWorkerEnv } from '@apps/stack/worker';
import worker from '@apps/stack/worker';

const APP_ORIGIN = 'https://app.example.test';
const context = {
  waitUntil: (_promise: Promise<unknown>) => undefined,
  passThroughOnException: () => undefined,
};

const legacyBindings = {
  ADS_ENABLED: 'true',
  ADSENSE_H5_ENABLED: 'true',
  ADSENSE_CLIENT_ID: 'ca-pub-1234567890123456',
  ADMOB_ANDROID_UNIT: 'ca-app-pub-1234567890123457/1234567890',
};

test('stale ad settings cannot enable scripts or change document isolation', async () => {
  const policy =
    "default-src 'self'; script-src 'self'; frame-ancestors 'none'";
  const env: AppWorkerEnv = {
    ...legacyBindings,
    ASSETS: {
      fetch: async () =>
        new Response('<html></html>', {
          headers: {
            'content-security-policy': policy,
            'content-type': 'text/html',
            'cross-origin-embedder-policy': 'require-corp',
          },
        }),
    },
  };
  for (const path of [
    '/',
    '/privacy',
    '/terms/',
    '/delete-account.html',
    '/sso-callback',
  ]) {
    const response = await worker.fetch(
      new Request(APP_ORIGIN + path, { headers: { accept: 'text/html' } }),
      env,
      context
    );
    expect(response.headers.get('content-security-policy')).toBe(policy);
    expect(response.headers.get('cross-origin-embedder-policy')).toBe(
      'require-corp'
    );
  }
});

test.each(['/ads.txt', '/app-ads.txt'])(
  'stale settings publish no seller at %s',
  async (path) => {
    const response = await worker.fetch(
      new Request(APP_ORIGIN + path),
      {
        ...legacyBindings,
        ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
      },
      context
    );
    expect(response.status).toBe(404);
  }
);
