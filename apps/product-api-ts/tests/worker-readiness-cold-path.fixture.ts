import { mock } from 'bun:test';
import type { createServer } from '@libs/app-root-server-ts/create-server';
import { setOutboxConsumerRegistry } from '@libs/app-root-server-ts/outbox-drain';

const counts = { composed: 0, queried: 0, disconnected: 0, preparedGames: 0 };
const db = {
  connect: async () => {},
  disconnect: async () => {
    counts.disconnected++;
  },
  query: async () => {
    counts.queried++;
    return [{ ok: 1 }];
  },
  run: async () => ({ changes: 0, lastInsertRowid: 0 }),
  transaction: async (work: (tx: unknown) => Promise<unknown>) => work(db),
  prepare: () => {
    throw new Error('unexpected prepared statement');
  },
};

await mock.module('@libs/app-root-server-ts/open-request-db-postgres', () => ({
  openRequestDb: async () => ({
    kind: 'postgres',
    sqlClient: db,
    pool: { end: async () => {} },
    ping: async () => {},
  }),
}));

await mock.module('@libs/app-root-server-ts/object-store', () => ({
  createApiObjectStore: async () => ({}),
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

const hubPublishes: string[] = [];
const hubNamespace = {
  idFromName: (name: string) => ({ name }),
  get: (id: object) => ({
    fetch: async (request: Request) => {
      hubPublishes.push(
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
  DATABASE_URL: 'postgres://fixture:fixture@localhost/fixture',
  API_URL: 'https://api.example',
  AUTH_SECRET: 'a'.repeat(64),
  DEPLOYMENT_PROTECTION: 'production',
  DEPLOYMENT_ENVIRONMENT: 'prd',
  PUBSUB_HUB: hubNamespace,
  ...(process.argv.includes('--missing-auth') ? { AUTH_SECRET: '' } : {}),
  ...(process.argv.includes('--missing-api-url') ? { API_URL: '' } : {}),
};

const response = await worker.fetch(
  new Request('https://api.example/api/health/ready'),
  env,
  ctx
);
const composedWhenAnswered = counts.composed;
const body: unknown = await response.json();
await Promise.all(background.splice(0));

process.stdout.write(
  JSON.stringify({
    status: response.status,
    contentType: response.headers.get('content-type'),
    cacheControl: response.headers.get('cache-control'),
    body,
    composedWhenAnswered,
    composedAfterBackground: counts.composed,
    queried: counts.queried,
    disconnected: counts.disconnected,
    hubPublishes: hubPublishes.length,
    preparedGames: counts.preparedGames,
  })
);
