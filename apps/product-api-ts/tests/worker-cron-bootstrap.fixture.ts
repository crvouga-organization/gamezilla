import { mock, spyOn } from 'bun:test';
import type { createServer } from '@libs/app-root-server-ts/create-server';
import { setOutboxConsumerRegistry } from '@libs/app-root-server-ts/outbox-drain';
import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';

type SqlClient = Awaited<ReturnType<ServerEnv['openSqlClient']>>;

const counts = { composed: 0, queried: 0, closed: 0, objectStores: 0 };
const handoff = {
  active: false,
  requests: 0,
  opened: 0,
  openedOutside: 0,
  status: 0,
};
const db: SqlClient = {
  connect: async () => {},
  disconnect: async () => {},
  query: async () => {
    counts.queried++;
    return [];
  },
  run: async () => ({ changes: 0, lastInsertRowid: 0 }),
  transaction: async (work) => work(db),
  prepare: () => {
    throw new Error('unexpected prepared statement');
  },
};
await mock.module('@libs/app-root-server-ts/open-request-db-postgres', () => ({
  openRequestDb: async () => {
    handoff.opened++;
    if (!handoff.active) handoff.openedOutside++;
    return {
      kind: 'postgres',
      sqlClient: db,
      pool: {
        end: async () => {
          counts.closed++;
        },
      },
    };
  },
}));
await mock.module('@libs/app-root-server-ts/object-store', () => ({
  createApiObjectStore: async () => {
    counts.objectStores++;
    return {};
  },
}));
await mock.module('@libs/app-root-server-ts/create-server', () => ({
  createServer: async (
    _env: unknown,
    args: Parameters<typeof createServer>[1]
  ) => {
    counts.composed++;
    setOutboxConsumerRegistry(args.servers.outboxConsumers, args.app.topicMap);
    return { fetch: async () => new Response('ok') };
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
  Object.assign(captureMetrics, { preconnect: () => {} })
);
const hubRequests: string[] = [];
const hubNamespace = {
  idFromName: (name: string) => ({ name }),
  get: (id: object) => ({
    fetch: async (request: Request) => {
      hubRequests.push(
        `${String(Reflect.get(id, 'name'))} ${new URL(request.url).pathname}`
      );
      return new Response(null, { status: 204 });
    },
  }),
};
const { default: worker } = await import('@apps/product-api-ts/worker');
const background: Promise<unknown>[] = [];
const ctx = {
  waitUntil: (work: Promise<unknown>) => {
    background.push(work);
  },
  passThroughOnException: () => {},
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
              const response = await worker.fetch(request, env, ctx);
              handoff.status = response.status;
              return response;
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
    objectStores: counts.objectStores,
    handoffs: handoff.requests,
    handoffStatus: handoff.status,
    openedOutsideHandoff: handoff.openedOutside,
    openedByPublicRequest: handoff.opened - openedByCron,
    fetchMetricExports: fetchMetricExports + metrics.length - cronMetricExports,
    metrics,
    hubPublishes: hubRequests.filter((request) => request === 'hub /publish')
      .length,
  })
);
