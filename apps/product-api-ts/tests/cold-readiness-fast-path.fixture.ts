import { mock, spyOn } from 'bun:test';
import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';

type SqlClient = Awaited<ReturnType<ServerEnv['openSqlClient']>>;

const dbConnections: (number | undefined)[] = [];
const counts = {
  productServerLoaded: 0,
  roomBootLoaded: 0,
  metricsAggregatorLoaded: 0,
  telemetryLoaded: 0,
  dbOpens: 0,
  dbConnections,
  dbDisconnects: 0,
  hubPublishes: 0,
  parallelOverlap: false,
};

const overlap = { activeDbOpen: false, activeHubFetch: false };
const releaseDbOpen = Promise.withResolvers<void>();
const releaseHubFetch = Promise.withResolvers<void>();
const releaseDisconnect = Promise.withResolvers<void>();
const mode = process.argv[2] ?? 'cold-untraced';

const queryOk: SqlClient['query'] = async () => [{ ok: 1 }] as never;

const db: SqlClient = {
  connect: async () => {},
  disconnect: async () => {
    if (mode === 'cold-untraced') {
      await releaseDisconnect.promise;
    }
    counts.dbDisconnects += 1;
  },
  query: queryOk,
  run: async () => ({ changes: 0, lastInsertRowid: 0 }),
  transaction: async (work) => work(db),
  prepare: () => {
    throw new Error('unexpected prepared statement');
  },
};

await mock.module('@apps/product-api-ts/product-server', () => {
  counts.productServerLoaded += 1;
  return {
    default: {
      fetch: async () => new Response('unexpected product server'),
      scheduled: async () => {},
    },
  };
});

await mock.module('@apps/product-api-ts/room-boot', () => {
  counts.roomBootLoaded += 1;
  return {
    createRoomServerClass: () =>
      class FakeRoom {
        fetch = async () => new Response('room');
      },
  };
});

if (mode === 'cold-untraced') {
  await mock.module(
    '@pkgs/observability-root-server-ts/metrics-aggregate-handler',
    () => {
      counts.metricsAggregatorLoaded += 1;
      return {
        createMetricsAggregator: () => ({
          fetch: async () => new Response(null, { status: 204 }),
        }),
      };
    }
  );
  await mock.module('@apps/product-api-ts/worker-telemetry', () => {
    counts.telemetryLoaded += 1;
    return {
      ensureWorkerTelemetry: () => {
        throw new Error('unexpected telemetry');
      },
    };
  });
}

await mock.module('@libs/app-root-server-ts/open-request-db-postgres', () => ({
  openRequestDb: async (
    _url: string,
    _scope: unknown,
    options?: { readonly connections?: number }
  ) => {
    counts.dbOpens += 1;
    counts.dbConnections.push(options?.connections);
    if (mode === 'db-open-fails') {
      throw new Error('connection refused');
    }
    if (mode === 'parallel-check') {
      overlap.activeDbOpen = true;
      if (overlap.activeHubFetch) {
        counts.parallelOverlap = true;
        releaseDbOpen.resolve();
        releaseHubFetch.resolve();
      }
      await releaseDbOpen.promise;
      overlap.activeDbOpen = false;
    }
    return {
      kind: 'postgres',
      sqlClient: db,
      pool: { end: async () => {} },
      ping: async () => {},
    };
  },
}));

const exportedTraces: unknown[] = [];
const tracesUrl = 'https://traces.example/v1/traces';
if (mode === 'traced') {
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (...[input, init]: Parameters<typeof fetch>) => {
        const request = new Request(input, init);
        if (request.url === tracesUrl) {
          exportedTraces.push(await request.json());
          return new Response('{}', { status: 200 });
        }
        throw new Error(`Unexpected fetch to ${request.url}`);
      },
      { preconnect: () => {} }
    )
  );
}

const hubNamespace = {
  idFromName: (name: string) => ({ name }),
  get: () => ({
    fetch: async () => {
      counts.hubPublishes += 1;
      if (mode === 'parallel-check') {
        overlap.activeHubFetch = true;
        if (overlap.activeDbOpen) {
          counts.parallelOverlap = true;
          releaseDbOpen.resolve();
          releaseHubFetch.resolve();
        }
        await releaseHubFetch.promise;
        overlap.activeHubFetch = false;
      }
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
  SECRETS_ENV: 'prd',
  DATABASE_URL: 'postgres://fixture:fixture@localhost/fixture',
  DEPLOYMENT_PROTECTION: 'production',
  DEPLOYMENT_ENVIRONMENT: 'prd',
  PUBSUB_HUB: hubNamespace,
  ...(mode === 'traced' ? { OBSERVABILITY_COLLECTOR_URL: tracesUrl } : {}),
};

if (mode === 'cold-untraced') {
  const health = await worker.fetch(
    new Request('https://api.example/api/health'),
    env,
    ctx
  );
  const pubsubHealth = await worker.fetch(
    new Request('https://api.example/api/pubsub/health'),
    env,
    ctx
  );
  const ready = await worker.fetch(
    new Request('https://api.example/api/health/ready'),
    env,
    ctx
  );
  const disconnectsBeforeWaitUntil = counts.dbDisconnects;
  releaseDisconnect.resolve();
  await Promise.all(background.splice(0));
  const missingSecrets = await worker.fetch(
    new Request('https://api.example/api/health/ready'),
    { DEPLOYMENT_PROTECTION: 'production' },
    ctx
  );
  const missingHub = await worker.fetch(
    new Request('https://api.example/api/pubsub/health'),
    { DEPLOYMENT_PROTECTION: 'production' },
    ctx
  );
  process.stdout.write(
    JSON.stringify({
      counts,
      healthStatus: health.status,
      healthBody: await health.json(),
      pubsubStatus: pubsubHealth.status,
      readyStatus: ready.status,
      readyContentType: ready.headers.get('content-type'),
      readyCacheControl: ready.headers.get('cache-control'),
      readyBody: await ready.json(),
      disconnectsBeforeWaitUntil,
      disconnectsAfterWaitUntil: counts.dbDisconnects,
      missingSecretsStatus: missingSecrets.status,
      missingSecretsBody: await missingSecrets.json(),
      missingHubStatus: missingHub.status,
    })
  );
} else if (mode === 'parallel-check') {
  const ready = await worker.fetch(
    new Request('https://api.example/api/health/ready'),
    env,
    ctx
  );
  await Promise.all(background.splice(0));
  process.stdout.write(
    JSON.stringify({
      counts,
      readyStatus: ready.status,
      readyBody: await ready.json(),
    })
  );
} else if (mode === 'db-open-fails') {
  const ready = await worker.fetch(
    new Request('https://api.example/api/health/ready'),
    env,
    ctx
  );
  await Promise.all(background.splice(0));
  process.stdout.write(
    JSON.stringify({
      counts,
      readyStatus: ready.status,
      readyBody: await ready.json(),
    })
  );
} else if (mode === 'traced') {
  const healthTraceId = '11111111111111111111111111111111';
  const readyTraceId = '22222222222222222222222222222222';
  const health = await worker.fetch(
    new Request('https://api.example/api/health', {
      headers: { traceparent: `00-${healthTraceId}-aaaaaaaaaaaaaaaa-01` },
    }),
    env,
    ctx
  );
  const ready = await worker.fetch(
    new Request('https://api.example/api/health/ready', {
      headers: { traceparent: `00-${readyTraceId}-bbbbbbbbbbbbbbbb-01` },
    }),
    env,
    ctx
  );
  await Promise.all(background.splice(0));
  process.stdout.write(
    JSON.stringify({
      counts,
      healthStatus: health.status,
      readyStatus: ready.status,
      exportedTraces,
    })
  );
}
