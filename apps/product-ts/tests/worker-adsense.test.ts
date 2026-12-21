import { expect, test } from 'bun:test';
import type { AppWorkerEnv } from '@apps/product-ts/worker';
import worker from '@apps/product-ts/worker';

const APP_ORIGIN = 'https://app.example.test';
const context = {
  waitUntil: (_promise: Promise<unknown>) => undefined,
  passThroughOnException: () => undefined,
};

test('H5 AdSense CSP relaxes when ADSENSE_H5_ENABLED falls back to ADS_ENABLED', async () => {
  const policy =
    "default-src 'self'; script-src 'self'; frame-ancestors 'none'";
  const htmlAssets: AppWorkerEnv['ASSETS'] = {
    fetch: () =>
      new Promise((resolve) => {
        resolve(
          new Response('<html></html>', {
            headers: {
              'content-security-policy': policy,
              'content-type': 'text/html',
            },
          })
        );
      }),
  };
  const fetchHome = (
    flags: Pick<AppWorkerEnv, 'ADSENSE_H5_ENABLED' | 'ADS_ENABLED'>
  ) =>
    worker.fetch(
      new Request(APP_ORIGIN + '/', { headers: { accept: 'text/html' } }),
      {
        ...flags,
        ADSENSE_CLIENT_ID: 'ca-pub-1234567890123456',
        ASSETS: htmlAssets,
      },
      context
    );

  const fallbackEnabled = await fetchHome({ ADS_ENABLED: 'true' });
  expect(fallbackEnabled.headers.get('content-security-policy')).toContain(
    'https://*.googlesyndication.com'
  );

  const explicitDisabled = await fetchHome({
    ADSENSE_H5_ENABLED: 'false',
    ADS_ENABLED: 'true',
  });
  expect(explicitDisabled.headers.get('content-security-policy')).toBe(policy);

  const explicitEnabled = await fetchHome({
    ADSENSE_H5_ENABLED: 'true',
    ADS_ENABLED: 'false',
  });
  expect(explicitEnabled.headers.get('content-security-policy')).toContain(
    'https://*.googlesyndication.com'
  );
});
