import { mock, spyOn } from 'bun:test';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createTelemetryBatcher } from '@platform/observability-archive-shared/archive-batcher';
import { TELEMETRY_BATCH_PATH } from '@platform/observability-archive-shared/batched-archive-http';
import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';

const counts = {
  productServerLoaded: 0,
  rootHealthBootLoaded: 0,
  openRequestDbLoaded: 0,
  roomBootLoaded: 0,
  metricsAggregatorLoaded: 0,
  telemetryLoaded: 0,
  dbOpens: 0,
  dbDisconnects: 0,
  hubPublishes: 0,
  parallelOverlap: false,
};

const overlap = { activeDbOpen: false, activeHubFetch: false };
const releaseDbOpen = Promise.withResolvers<void>();
const releaseHubFetch = Promise.withResolvers<void>();
const releaseDisconnect = Promise.withResolvers<void>();
const mode = process.argv[2] ?? 'cold-untraced';

const db = {
  connect: async () => {},
  disconnect: async () => {
    if (mode === 'cold-untraced') {
      await releaseDisconnect.promise;
    }
    counts.dbDisconnects += 1;
  },
  query: async () => [{ ok: 1 }],
  run: async () => ({ changes: 0, lastInsertRowid: 0 }),
  transaction: async (work: (tx: unknown) => Promise<unknown>) => work(db),
  prepare: () => {
    throw new Error('unexpected prepared statement');
  },
};

await mock.module('@apps/api/product-server', () => {
  counts.productServerLoaded += 1;
  return {
    default: {
      fetch: async () => new Response('unexpected product server'),
      scheduled: async () => {},
    },
  };
});

await mock.module('@apps/api/room-boot', () => {
  counts.roomBootLoaded += 1;
  const FakeRoom = class FakeRoom {
    fetch = async () => new Response('room');
  };
  return {
    createRoomServerWithTelemetry: () => FakeRoom,
  };
});

if (mode === 'health-only') {
  await mock.module('@apps/api/root-health-boot', () => {
    counts.rootHealthBootLoaded += 1;
    return {
      handleRootHealth: async () => new Response('unexpected root health boot'),
    };
  });
}

if (mode === 'cold-untraced') {
  await mock.module(
    '@platform/observability-server/metrics-aggregate-handler',
    () => {
      counts.metricsAggregatorLoaded += 1;
      return {
        createMetricsAggregator: () => ({
          fetch: async () => new Response(null, { status: 204 }),
        }),
      };
    }
  );
  await mock.module('@apps/api/worker-telemetry', () => {
    counts.telemetryLoaded += 1;
    return {
      ensureWorkerTelemetry: () => {
        throw new Error('unexpected telemetry');
      },
    };
  });
}

await mock.module('@product/app-root-server/open-request-db-postgres', () => {
  counts.openRequestDbLoaded += 1;
  return {
    openRequestDb: async () => {
      throw new Error('unexpected openRequestDb on cold readiness');
    },
  };
});

await mock.module(
  '@product/app-root-server/open-readiness-db-postgres',
  () => ({
    openReadinessDb: async () => {
      counts.dbOpens += 1;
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
      return db;
    },
  })
);

const archive = new ObjectStoreImplInMemory();
const archiveSettings = {
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_BUCKET: 'objects',
  S3_ENDPOINT: 'https://objects.example',
  S3_REGION: 'auto',
};
if (mode === 'traced') {
  await mock.module('@product/app-root-server/telemetry-archive-store', () => ({
    missingTelemetryArchiveSettings: () => [],
    telemetryArchiveStore: () => archive,
  }));
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (...[input, init]: Parameters<typeof fetch>) => {
        throw new Error(`Unexpected fetch to ${new Request(input, init).url}`);
      },
      { preconnect: () => {} }
    )
  );
}

async function archivedTraces() {
  const keys = await archive.listKeys('telemetry/');
  const traces = keys.filter((key) => key.startsWith('telemetry/prd/traces/'));
  return {
    keys,
    documents: await Promise.all(
      traces.map(async (key) =>
        JSON.parse((await readUtf8(archive, key)) ?? '')
      )
    ),
  };
}

const ARCHIVED_AT_MS = 1_800_000_000_000;
const kept = new Map<string, unknown>();
const archivedDocuments = { count: 0 };
const telemetryBatcher = createTelemetryBatcher({
  storage: {
    put: async (entries) => {
      for (const [key, value] of Object.entries(entries)) kept.set(key, value);
    },
    list: async ({ prefix }) =>
      new Map([...kept].filter(([key]) => key.startsWith(prefix))),
    delete: async (keys) => {
      for (const key of keys) kept.delete(key);
    },
  },
  write: async (document) => {
    await writeTelemetryDocument(archive, { environment: 'prd', ...document });
  },
  now: () => ARCHIVED_AT_MS,
  timers: { setTimeout: (save) => queueMicrotask(save) },
  createId: () => `document-${String(++archivedDocuments.count)}`,
});

const hubNamespace = {
  idFromName: (name: string) => ({ name }),
  get: () => ({
    fetch: async (request: Request) => {
      if (new URL(request.url).pathname === TELEMETRY_BATCH_PATH) {
        return telemetryBatcher.fetch(request);
      }
      if (new URL(request.url).pathname.startsWith('/__metrics/')) {
        return new Response(null, { status: 204 });
      }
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

const { default: worker } = await import('@apps/api/worker');
const background: Promise<unknown>[] = [];
const ctx = {
  waitUntil: (work: Promise<unknown>) => {
    background.push(work);
  },
  passThroughOnException: () => {},
};
const env = {
  SECRETS_ENV: 'prd',
  HYPERDRIVE: {
    connectionString: 'postgres://fixture:fixture@localhost/fixture',
  },
  DEPLOYMENT_PROTECTION: 'production',
  DEPLOYMENT_ENVIRONMENT: 'prd',
  PUBSUB_HUB: hubNamespace,
  ...(mode === 'traced' ? archiveSettings : {}),
};

if (mode === 'health-only') {
  await mock.module('@apps/api/root-health-boot', () => {
    counts.rootHealthBootLoaded += 1;
    return {
      handleRootHealth: async () => new Response('unexpected root health boot'),
    };
  });
}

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
  const missingDbUrl = await worker.fetch(
    new Request('https://api.example/api/health/ready'),
    { DEPLOYMENT_PROTECTION: 'production', SECRETS_ENV: 'prd' },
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
      missingDbUrlStatus: missingDbUrl.status,
      missingDbUrlBody: await missingDbUrl.json(),
      missingHubStatus: missingHub.status,
    })
  );
} else if (mode === 'health-only') {
  const health = await worker.fetch(
    new Request('https://api.example/api/health'),
    env,
    ctx
  );
  const headHealth = await worker.fetch(
    new Request('https://api.example/api/health', { method: 'HEAD' }),
    env,
    ctx
  );
  process.stdout.write(
    JSON.stringify({
      counts,
      healthStatus: health.status,
      healthBody: await health.json(),
      headStatus: headHealth.status,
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
  await telemetryBatcher.flush();
  const archived = await archivedTraces();
  process.stdout.write(
    JSON.stringify({
      counts,
      healthStatus: health.status,
      readyStatus: ready.status,
      archiveKeys: archived.keys,
      exportedTraces: archived.documents,
    })
  );
}
