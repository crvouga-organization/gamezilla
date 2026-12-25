import { expect, test } from 'bun:test';
import productServer from '@apps/product-api-ts/product-server';
import { handleRootBugReport } from '@apps/product-api-ts/root-bug-report-boot';
import {
  fatalConfigResponse,
  handleHealthRequest,
} from '@apps/product-api-ts/worker-route-responses';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import type { ExecutionContext } from '@libs/app-root-shared-ts/worker-handler';

const ctx: ExecutionContext = {
  waitUntil: () => {},
  passThroughOnException: () => {},
};

async function boot(protection: 'production' | 'standard') {
  const env: ApiWorkerEnv = { DEPLOYMENT_PROTECTION: protection };
  const response = await productServer.fetch(
    new Request('https://api.example/api/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries: [] }),
    }),
    env,
    ctx
  );
  const body: unknown = await response.json();
  return { status: response.status, body };
}

// regression: misconfiguration-reason-public-in-production
test('a boot failure response never includes the configuration exception', async () => {
  const production = await boot('production');
  expect(production.status).toBe(503);
  expect(production.body).toEqual({ error: 'api misconfigured' });

  for (const protection of ['production', 'standard'] as const) {
    const response = fatalConfigResponse(
      new Request('https://api.example/api/query'),
      { DEPLOYMENT_PROTECTION: protection }
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'api misconfigured' });
  }
});

test('a standard boot failure surfaces no configuration detail', async () => {
  let message = '';
  try {
    await boot('standard');
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message).toBe('Worker returned HTTP 503 in a standard environment');
});

test('health responses disable caching and sniffing', () => {
  const getResponse = handleHealthRequest(
    new Request('https://api.example/api/health', { method: 'GET' }),
    '/api/health',
    { DEPLOYMENT_PROTECTION: 'production', API_URL: 'https://api.example' }
  );
  expect(getResponse?.status).toBe(200);
  expect(getResponse?.headers.get('Cache-Control')).toBe('no-store');
  expect(getResponse?.headers.get('X-Content-Type-Options')).toBe('nosniff');

  const headResponse = handleHealthRequest(
    new Request('https://api.example/api/health', { method: 'HEAD' }),
    '/api/health',
    { DEPLOYMENT_PROTECTION: 'production', API_URL: 'https://api.example' }
  );
  expect(headResponse?.status).toBe(200);
  expect(headResponse?.headers.get('Cache-Control')).toBe('no-store');
  expect(headResponse?.headers.get('X-Content-Type-Options')).toBe('nosniff');
});

test('production bug report unavailability hides internal reason and sets no-store and CORS headers', async () => {
  const response = await handleRootBugReport(
    new Request('https://api.example/api/bug-reports', {
      method: 'POST',
      headers: { Origin: 'https://www.example' },
    }),
    {
      DEPLOYMENT_PROTECTION: 'production',
      API_URL: 'https://api.example',
    },
    ctx
  );
  expect(response.status).toBe(503);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe(
    'https://www.example'
  );
  expect(await response.json()).toEqual({
    error: 'Bug reports cannot be received right now',
  });
});
