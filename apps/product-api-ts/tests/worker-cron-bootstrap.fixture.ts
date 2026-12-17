import { mock, spyOn } from 'bun:test';
import type { createServer } from '@libs/app-root-server-ts/create-server';
import { setOutboxConsumerRegistry } from '@libs/app-root-server-ts/outbox-drain';
import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';

type SqlClient = Awaited<ReturnType<ServerEnv['openSqlClient']>>;

const counts = { composed: 0, queried: 0, closed: 0 };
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
  openRequestDb: async () => ({
    kind: 'postgres',
    sqlClient: db,
    pool: {
      end: async () => {
        counts.closed++;
      },
    },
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
};
const cron = (scheduledTime: number) => ({
  cron: '*/1 * * * *',
  scheduledTime,
  noRetry: false,
});

async function settle<T>(work: Promise<T>): Promise<T> {
  const value = await work;
  await Promise.all(background.splice(0));
  return value;
}

const health = () =>
  settle(worker.fetch(new Request('https://api.example/api/health'), env, ctx));

async function boundedMetricsRun() {
  await health();
  const fetchMetricExports = metrics.length;
  await settle(worker.scheduled(cron(0), env, ctx));
  await settle(worker.scheduled(cron(60_000), env, ctx));
  const cronMetricExports = metrics.length;
  await health();
  return {
    composed: counts.composed,
    queried: counts.queried > 0,
    closed: counts.closed,
    fetchMetricExports: fetchMetricExports + metrics.length - cronMetricExports,
    metrics,
  };
}

async function placedRun() {
  const handedOn: Request[] = [];
  const self = (status: number) => ({
    fetch: async (request: Request) => {
      handedOn.push(request);
      return new Response(null, { status });
    },
  });
  await settle(worker.scheduled(cron(0), { ...env, SELF: self(204) }, ctx));
  const queriedByCron = counts.queried;
  const failure = await worker
    .scheduled(cron(60_000), { ...env, SELF: self(503) }, ctx)
    .then(
      () => null,
      (error: unknown) => String(error)
    );
  const [round] = handedOn;
  if (round === undefined) throw new Error('The cron handed no round on');
  await settle(
    worker.fetch(
      new Request(
        `https://api.example${new URL(round.url).pathname}`,
        round.clone()
      ),
      env,
      ctx
    )
  );
  const queriedByStranger = counts.queried;
  const answered = await settle(worker.fetch(round, env, ctx));
  return {
    queriedByCron,
    queriedByStranger,
    queriedByRound: counts.queried,
    closed: counts.closed,
    answered: answered.status,
    failure,
  };
}

const run = process.argv.includes('--placed') ? placedRun : boundedMetricsRun;
process.stdout.write(JSON.stringify(await run()));
