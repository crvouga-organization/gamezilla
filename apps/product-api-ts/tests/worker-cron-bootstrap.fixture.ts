import { mock, spyOn } from 'bun:test';
import type { createServer } from '@libs/app-root-server-ts/create-server';
import { setOutboxConsumerRegistry } from '@libs/app-root-server-ts/outbox-drain';
import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';

type SqlClient = Awaited<ReturnType<ServerEnv['openSqlClient']>>;

const counts = { composed: 0, queried: 0, closed: 0 };
const handoff = { active: false, requests: 0, opened: 0, openedOutside: 0 };
const db: SqlClient = {
  connect: () => Promise.resolve(),
  disconnect: () => Promise.resolve(),
  query: () => {
    counts.queried++;
    return Promise.resolve([]);
  },
  run: () => Promise.resolve({ changes: 0, lastInsertRowid: 0 }),
  transaction: (work) => work(db),
  prepare: () => {
    throw new Error('unexpected prepared statement');
  },
};
await mock.module('@libs/app-root-server-ts/open-request-db-postgres', () => ({
  openRequestDb: () => {
    handoff.opened++;
    if (!handoff.active) handoff.openedOutside++;
    return Promise.resolve({
      kind: 'postgres',
      sqlClient: db,
      pool: {
        end: () => {
          counts.closed++;
          return Promise.resolve();
        },
      },
    });
  },
}));
await mock.module('@libs/app-root-server-ts/object-store', () => ({
  createApiObjectStore: () => Promise.resolve({}),
}));
await mock.module('@libs/app-root-server-ts/create-server', () => ({
  createServer: (_env: unknown, args: Parameters<typeof createServer>[1]) => {
    counts.composed++;
    setOutboxConsumerRegistry(args.servers.outboxConsumers, args.app.topicMap);
    return Promise.resolve({
      fetch: () => Promise.resolve(new Response('ok')),
    });
  },
}));
const metricsUrl = 'https://metrics.example/v1/metrics';
const metrics: unknown[] = [];
async function captureMetrics(...[input, init]: Parameters<typeof fetch>) {
  const request = new Request(input, init);
  if (request.url !== metricsUrl) throw new Error('Unexpected export endpoint');
  metrics.push(await request.json());
  return new Response('{}');
}
spyOn(globalThis, 'fetch').mockImplementation(
  Object.assign(captureMetrics, { preconnect: () => undefined })
);
const hubRequests: string[] = [];
const hubNamespace = {
  idFromName: (name: string) => ({ name }),
  get: (id: object) => ({
    fetch: (request: Request) => {
      hubRequests.push(
        `${String(Reflect.get(id, 'name'))} ${new URL(request.url).pathname}`
      );
      return Promise.resolve(new Response(null, { status: 204 }));
    },
  }),
};
const { default: worker } = await import('@apps/product-api-ts/worker');
const background: Promise<unknown>[] = [];
const ctx = {
  waitUntil: (work: Promise<unknown>) => {
    background.push(work);
  },
  passThroughOnException: () => undefined,
};
const env = {
  SECRETS_ENV: 'dev',
  ...(process.argv.includes('--partial-billing')
    ? { APPLE_IAP_KEY_ID: 'incomplete' }
    : {}),
  DATABASE_URL: 'postgres://fixture:fixture@localhost/fixture',
  DEPLOYMENT_PROTECTION: 'production',
  DEPLOYMENT_ENVIRONMENT: 'prd',
  OBSERVABILITY_METRICS_URL: metricsUrl,
  ...(process.argv.includes('--hub') ? { PUBSUB_HUB: hubNamespace } : {}),
  ...(process.argv.includes('--self-binding')
    ? {
        SELF: {
          fetch: async (request: Request) => {
            handoff.requests++;
            handoff.active = true;
            try {
              return await worker.fetch(request, env, ctx);
            } finally {
              handoff.active = false;
            }
          },
        },
      }
    : {}),
};
if (process.argv.includes('--preflight')) {
  const preflight = await worker.fetch(
    new Request('https://api.example/api/auth/session', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://api.example',
        'Access-Control-Request-Method': 'GET',
      },
    }),
    env,
    ctx
  );
  const composedWhenAnswered = counts.composed;
  await Promise.all(background.splice(0));
  process.stdout.write(
    JSON.stringify({
      status: preflight.status,
      composedWhenAnswered,
      composed: counts.composed,
      opened: handoff.opened,
    })
  );
  process.exit(0);
}
await worker.fetch(new Request('https://api.example/api/health'), env, ctx);
await Promise.all(background.splice(0));
const fetchMetricExports = metrics.length;
await worker.scheduled(
  { cron: '*/1 * * * *', scheduledTime: 0, noRetry: false },
  env,
  ctx
);
await Promise.all(background.splice(0));
await worker.scheduled(
  { cron: '*/1 * * * *', scheduledTime: 60_000, noRetry: false },
  env,
  ctx
);
await Promise.all(background.splice(0));
const cronMetricExports = metrics.length;
await worker.fetch(new Request('https://api.example/api/health'), env, ctx);
await Promise.all(background.splice(0));
const openedByCron = handoff.opened;
await worker.fetch(
  new Request('https://api.example/api/scheduled-round', { method: 'POST' }),
  env,
  ctx
);
await Promise.all(background.splice(0));
process.stdout.write(
  JSON.stringify({
    composed: counts.composed,
    queried: counts.queried > 0,
    closed: counts.closed,
    handoffs: handoff.requests,
    openedOutsideHandoff: handoff.openedOutside,
    openedByPublicRequest: handoff.opened - openedByCron,
    fetchMetricExports: fetchMetricExports + metrics.length - cronMetricExports,
    metrics,
    hubPublishes: hubRequests.filter((request) => request === 'hub /publish')
      .length,
  })
);
