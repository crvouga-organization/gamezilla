import { mock, spyOn } from 'bun:test';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { createServer } from '@product/app-root-server/create-server';
import { setOutboxConsumerRegistry } from '@product/app-root-server/outbox-drain';
import type { ServerEnv } from '@product/app-root-shared/server-env';

type SqlClient = Awaited<ReturnType<ServerEnv['openSqlClient']>>;

const counts = {
  composed: 0,
  queried: 0,
  closed: 0,
  objectStores: 0,
  readinessDbLoaded: 0,
  readinessDbOpened: 0,
  rootHealthBootLoaded: 0,
  readinessLoadedBeforeScheduled: false,
};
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
await mock.module('@product/app-root-server/open-request-db-postgres', () => ({
  openRequestDb: async () => {
    if (handoff.opened === 0) {
      counts.readinessLoadedBeforeScheduled =
        counts.readinessDbLoaded > 0 && counts.rootHealthBootLoaded > 0;
    }
    handoff.opened++;
    if (!handoff.active) handoff.openedOutside++;
    return {
      kind: 'postgres',
      sqlClient: db,
      ping: async () => {},
      pool: {
        end: async () => {
          counts.closed++;
        },
      },
    };
  },
}));
await mock.module('@product/app-root-server/object-store', () => ({
  createApiObjectStore: async () => {
    counts.objectStores++;
    return {};
  },
}));
await mock.module('@apps/api/readiness-db', () => {
  counts.readinessDbLoaded++;
  return {
    openReadinessSqlClient: async () => {
      counts.readinessDbOpened++;
      throw new Error('cron must not open readiness postgres');
    },
  };
});
await mock.module('@apps/api/root-health-boot', () => {
  counts.rootHealthBootLoaded++;
  return {
    handleRootHealth: async () => {
      throw new Error('cron must not answer readiness over HTTP');
    },
  };
});
await mock.module('@product/app-root-server/create-server', () => ({
  createServer: async (
    _env: unknown,
    args: Parameters<typeof createServer>[1]
  ) => {
    counts.composed++;
    setOutboxConsumerRegistry(args.servers.outboxConsumers, args.app.topicMap);
    return { fetch: async () => new Response('ok') };
  },
}));
const archive = new ObjectStoreImplInMemory();
const archived = spyOn(archive, 'put');
await mock.module('@product/app-root-server/telemetry-archive-store', () => ({
  missingTelemetryArchiveSettings: () => [],
  telemetryArchiveStore: () => archive,
}));
async function archivedMetrics(): Promise<unknown[]> {
  const inOrder = archived.mock.calls
    .map(([key]) => key)
    .filter((key) => key.startsWith('telemetry/prd/metrics/'));
  return Promise.all(
    inOrder.map(async (key) => JSON.parse((await readUtf8(archive, key)) ?? ''))
  );
}
async function unexpectedFetch(
  ...[input, init]: Parameters<typeof fetch>
): Promise<Response> {
  throw new Error(`Unexpected fetch to ${new Request(input, init).url}`);
}
spyOn(globalThis, 'fetch').mockImplementation(
  Object.assign(unexpectedFetch, { preconnect: () => {} })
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
const { default: worker } = await import('@apps/api/worker');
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
  HYPERDRIVE: {
    connectionString: 'postgres://fixture:fixture@localhost/fixture',
  },
  DEPLOYMENT_PROTECTION: 'production',
  DEPLOYMENT_ENVIRONMENT: 'prd',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_BUCKET: 'objects',
  S3_ENDPOINT: 'https://objects.example',
  S3_REGION: 'auto',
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
const fetchMetricExports = (await archivedMetrics()).length;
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
const cronMetricExports = (await archivedMetrics()).length;
await worker.fetch(new Request('https://api.example/api/health'), env, ctx);
await Promise.all(background.splice(0));
const openedByCron = handoff.opened;
await worker.fetch(
  new Request('https://api.example/api/scheduled-round', { method: 'POST' }),
  env,
  ctx
);
await Promise.all(background.splice(0));
const metrics = await archivedMetrics();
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
    readinessDbLoaded: counts.readinessDbLoaded,
    readinessDbOpened: counts.readinessDbOpened,
    rootHealthBootLoaded: counts.rootHealthBootLoaded,
    readinessLoadedBeforeScheduled: counts.readinessLoadedBeforeScheduled,
  })
);
