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
  expect(await openedFor('/api/query', batch(30))).toEqual([
    { expectedReads: 30 },
  ]);
  expect(
    await openedFor('/api/query', batch(30), { omitContentLength: true })
  ).toEqual([{ expectedReads: 30 }]);
});

test('other requests and unreadable batches open the database as before', async () => {
  expect(await openedFor('/api/mutations', batch(30))).toEqual([undefined]);
  expect(await openedFor('/api/query', 'not json')).toEqual([undefined]);
});
