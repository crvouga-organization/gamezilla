import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createRecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import type { OpenSqlClient } from '@product/app-module-shared/sync';
import {
  createRequestDbMiddleware,
  QUERY_DB_OPEN_HEDGE_AFTER_MS,
} from '@product/app-root-server/request-db-middleware';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import type { AuthContext } from '@product/auth-shared/types';
import { Hono } from 'hono';

function unused(): never {
  throw new Error('not used by this test');
}

function isRowOf<T extends Record<string, unknown>>(
  value: unknown
): value is T {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function emptyButNumbered<T extends Record<string, unknown>>(
  query: Sql<T>
): Promise<T[]> {
  const rows: readonly unknown[] = query.sql.includes(
    'INSERT INTO sync_engine_topic_seq'
  )
    ? [{ topic: 'system:client_config', n: 1 }]
    : [];
  return rows.filter(isRowOf<T>);
}

async function openedFor(
  path: string,
  body: string,
  options?: { readonly omitContentLength?: boolean }
) {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const opened: Parameters<OpenSqlClient>[0][] = [];
  const client: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: unused,
    run: unused,
    prepare: unused,
    transaction: unused,
  };
  const app = new Hono<ApiHonoEnv<AuthContext>>();
  app.use(
    createRequestDbMiddleware(createRecordSecretStore({}), {
      objectStore: new ObjectStoreImplInMemory(),
      authServer: {
        provider: 'none',
        verifySessionToken: unused,
        getUser: unused,
        deleteUser: unused,
      },
      protection: 'standard',
      clock,
      timers,
      random: () => 0.5,
      http: { fetch: unused },
      createId: () => 'id',
      desiredClientConfig: null,
      skipDatabaseUrlPolicy: true,
      openSqlClient: async (args) => {
        opened.push(args);
        return client;
      },
    })
  );
  app.post('*', async (c) => c.text(await c.req.text()));
  const answered = await app.request(path, {
    method: 'POST',
    ...(options?.omitContentLength === true
      ? {}
      : { headers: { 'content-length': String(body.length) } }),
    body,
  });
  expect(await answered.text()).toBe(body);
  return opened;
}

const batch = (size: number) =>
  JSON.stringify({
    queries: Array.from({ length: size }, () => ({ name: 'ownUser' })),
  });

test('the database is told how many reads a load is about to make as it opens', async () => {
  expect(await openedFor('/api/query', batch(1))).toEqual([
    { connections: 1, hedgeOpenAfterMs: QUERY_DB_OPEN_HEDGE_AFTER_MS },
  ]);
  expect(await openedFor('/api/query', batch(4))).toEqual([
    {
      connections: 2,
      expectedReads: 1,
      hedgeOpenAfterMs: QUERY_DB_OPEN_HEDGE_AFTER_MS,
    },
  ]);
  expect(await openedFor('/api/query', batch(30))).toEqual([
    {
      connections: 3,
      expectedReads: 30,
      hedgeOpenAfterMs: QUERY_DB_OPEN_HEDGE_AFTER_MS,
    },
  ]);
  expect(await openedFor('/api/query', batch(35))).toEqual([
    {
      connections: 4,
      expectedReads: 35,
      hedgeOpenAfterMs: QUERY_DB_OPEN_HEDGE_AFTER_MS,
    },
  ]);
  expect(
    await openedFor('/api/query', batch(30), { omitContentLength: true })
  ).toEqual([
    {
      connections: 3,
      expectedReads: 30,
      hedgeOpenAfterMs: QUERY_DB_OPEN_HEDGE_AFTER_MS,
    },
  ]);
});

test('mutations pin one connection and other requests or unreadable batches open the database as before', async () => {
  expect(await openedFor('/api/mutations', batch(30))).toEqual([
    { connections: 1 },
  ]);
  expect(await openedFor('/api/other', batch(30))).toEqual([undefined]);
  expect(await openedFor('/api/query', 'not json')).toEqual([
    { connections: 3, hedgeOpenAfterMs: QUERY_DB_OPEN_HEDGE_AFTER_MS },
  ]);
});

function sessionRouteApp(opened: Parameters<OpenSqlClient>[0][]) {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const client: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: emptyButNumbered,
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    prepare: unused,
    transaction: async (fn) => fn(client),
  };
  return new Hono<ApiHonoEnv<AuthContext>>()
    .use(
      '*',
      createRequestDbMiddleware(createRecordSecretStore({}), {
        objectStore: new ObjectStoreImplInMemory(),
        authServer: {
          provider: 'none',
          verifySessionToken: unused,
          getUser: unused,
          deleteUser: unused,
        },
        protection: 'standard',
        clock,
        timers,
        random: () => 0.5,
        http: { fetch: unused },
        createId: () => 'id',
        desiredClientConfig: {
          kind: 'complete',
          google: false,
          apple: false,
          billing: false,
          tts: false,
          googleWebClientId: null,
          pubsubUrl: null,
          permissionPolicy: {},
          billingGracePeriodMs: 0,
        },
        skipDatabaseUrlPolicy: true,
        openSqlClient: async (args) => {
          opened.push(args);
          return client;
        },
      })
    )
    .get('/api/auth/session', (c) => c.json({ ok: true }))
    .post('/api/identity/anon/ensure', (c) => c.json({ ok: true }))
    .post('/api/identity/refresh', (c) => c.json({ ok: true }))
    .get('/api/feedback/bug-reporter-trust', (c) => c.json({ ok: true }))
    .get('/api/pubsub', (c) => c.json({ ok: true }));
}

test('session routes size database connections for cold and warm handshakes', async () => {
  const opened: Parameters<OpenSqlClient>[0][] = [];
  const app = sessionRouteApp(opened);

  expect((await app.request('/api/auth/session')).status).toBe(200);
  expect(
    (await app.request('/api/identity/anon/ensure', { method: 'POST' })).status
  ).toBe(200);
  expect(
    (await app.request('/api/identity/refresh', { method: 'POST' })).status
  ).toBe(200);
  expect((await app.request('/api/pubsub')).status).toBe(200);
  expect((await app.request('/api/pubsub')).status).toBe(200);
  expect((await app.request('/api/feedback/bug-reporter-trust')).status).toBe(
    200
  );

  expect(opened).toEqual([
    { connections: 1 },
    { connections: 1 },
    { connections: 2, expectedReads: 1 },
    { connections: 1 },
    { connections: 2, expectedReads: 1 },
    { connections: 1 },
  ]);
});

function recordingConfigClient(events: string[]): SqlClient {
  const client: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => {
      events.push('disconnect');
    },
    query: async (query) => {
      if (query.sql.includes('client_config'))
        events.push('client_config:read');
      return emptyButNumbered(query);
    },
    run: async (query) => {
      if (query.sql.includes('client_config')) {
        events.push('client_config:write');
      }
      return { changes: 0, lastInsertRowid: 0 };
    },
    prepare: unused,
    transaction: async (fn) => fn(client),
  };
  return client;
}

function deferredConfigMutationApp(events: string[]) {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const client = recordingConfigClient(events);
  return new Hono<ApiHonoEnv<AuthContext>>()
    .use(
      '*',
      createRequestDbMiddleware(createRecordSecretStore({}), {
        objectStore: new ObjectStoreImplInMemory(),
        authServer: {
          provider: 'none',
          verifySessionToken: unused,
          getUser: unused,
          deleteUser: unused,
        },
        protection: 'standard',
        clock,
        timers,
        random: () => 0.5,
        http: { fetch: unused },
        createId: () => 'id',
        desiredClientConfig: {
          kind: 'complete',
          google: false,
          apple: false,
          billing: false,
          tts: false,
          googleWebClientId: null,
          pubsubUrl: null,
          permissionPolicy: {},
          billingGracePeriodMs: 0,
        },
        skipDatabaseUrlPolicy: true,
        openSqlClient: async () => client,
      })
    )
    .post('/api/mutations', (c) => {
      apiRequestAsyncLocalStorage.getStore()?.afterResponse?.(async () => {
        events.push('outbox:start');
        await Promise.resolve();
        await Promise.resolve();
        events.push('outbox:done');
      });
      return c.json({ ok: true });
    });
}

test('deferred client_config materialization on /api/mutations waits until afterResponse delivery finishes', async () => {
  const events: string[] = [];
  const waitUntilWork: Promise<unknown>[] = [];
  const app = deferredConfigMutationApp(events);
  const response = await app.fetch(
    new Request('https://api.example.test/api/mutations', {
      method: 'POST',
      body: JSON.stringify({ mutations: [] }),
    }),
    undefined,
    {
      waitUntil: (promise: Promise<unknown>) => {
        waitUntilWork.push(promise);
      },
      passThroughOnException: () => undefined,
      props: {},
    }
  );
  expect(response.status).toBe(200);
  await Promise.all(waitUntilWork);
  const outboxDone = events.indexOf('outbox:done');
  const configRead = events.indexOf('client_config:read');
  const disconnect = events.indexOf('disconnect');
  expect(outboxDone).toBeGreaterThanOrEqual(0);
  expect(configRead).toBeGreaterThan(outboxDone);
  expect(disconnect).toBeGreaterThan(configRead);
});
