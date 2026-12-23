import { mock } from 'bun:test';

const counts = {
  productServerLoaded: 0,
  warmProductAppCalls: 0,
  telemetryLoaded: 0,
};

await mock.module('@apps/product-api-ts/product-server', () => {
  counts.productServerLoaded += 1;
  return {
    warmProductApp: () =>
      new Promise<void>((resolve) => {
        counts.warmProductAppCalls += 1;

        resolve();
      }),
    default: {
      fetch: () => Promise.resolve(new Response('unexpected product server')),
      scheduled: () => Promise.resolve(),
    },
  };
});

await mock.module('@apps/product-api-ts/worker-telemetry', () => {
  counts.telemetryLoaded += 1;
  return {
    ensureWorkerTelemetry: () => {
      throw new Error('unexpected telemetry');
    },
  };
});

const { default: worker } = await import('@apps/product-api-ts/worker');

const background: Promise<unknown>[] = [];
const ctx = {
  waitUntil: (work: Promise<unknown>) => {
    background.push(work);
  },
  passThroughOnException: () => undefined,
};
const env = {
  SECRETS_ENV: 'prd',
  API_URL: 'https://api.example.app',
  DEPLOYMENT_PROTECTION: 'production',
  DEPLOYMENT_ENVIRONMENT: 'prd',
};

const denied = await worker.fetch(
  new Request('https://api.example.app/api/query', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://evil.example',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,x-anon-id',
    },
  }),
  env,
  ctx
);
const backgroundAfterDenied = background.length;

const allowed = await worker.fetch(
  new Request('https://api.example.app/api/query', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://www.example.app',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers':
        'content-type,x-anon-id,x-sync-protocol',
    },
  }),
  env,
  ctx
);
const countsBeforeWaitUntil = { ...counts };
const backgroundAfterAllowed = background.length;
await Promise.all(background.splice(0));

process.stdout.write(
  JSON.stringify({
    deniedStatus: denied.status,
    backgroundAfterDenied,
    allowedStatus: allowed.status,
    allowedOrigin: allowed.headers.get('Access-Control-Allow-Origin'),
    allowedHeaders: allowed.headers.get('Access-Control-Allow-Headers'),
    allowedMaxAge: allowed.headers.get('Access-Control-Max-Age'),
    countsBeforeWaitUntil,
    backgroundAfterAllowed,
    countsAfterWaitUntil: counts,
  })
);
