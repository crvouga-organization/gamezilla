import { expect, test } from 'bun:test';
import { createRequestDbMiddleware } from '@libs/app-root-server-ts/request-db-middleware';
import type { ApiHonoEnv } from '@libs/auth-shared-ts/api-hono-env';
import type { AuthContext } from '@libs/auth-shared-ts/types';
import type { OpenSqlClient } from '@libs/sub-shared-ts/sync';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { createRecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { Hono } from 'hono';

function unused(): never {
  throw new Error('not used by this test');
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
  expect(await openedFor('/api/query', batch(1))).toEqual([{ connections: 1 }]);
  expect(await openedFor('/api/query', batch(4))).toEqual([
    { connections: 2, expectedReads: 1 },
  ]);
  expect(await openedFor('/api/query', batch(30))).toEqual([
    { connections: 3, expectedReads: 30 },
  ]);
  expect(
    await openedFor('/api/query', batch(30), { omitContentLength: true })
  ).toEqual([{ connections: 3, expectedReads: 30 }]);
});

test('mutations pin one connection and other requests or unreadable batches open the database as before', async () => {
  expect(await openedFor('/api/mutations', batch(30))).toEqual([
    { connections: 1 },
  ]);
  expect(await openedFor('/api/other', batch(30))).toEqual([undefined]);
  expect(await openedFor('/api/query', 'not json')).toEqual([
    { connections: 3 },
  ]);
});

function sessionRouteApp(opened: Parameters<OpenSqlClient>[0][]) {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const client: SqlClient = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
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
