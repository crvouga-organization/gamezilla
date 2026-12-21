import { afterEach, expect, test } from 'bun:test';
import { registerAccountDeletionConsumers } from '@libs/auth-shared-ts/account-deletion-consumers';
import { accountMutationEnv } from '@libs/auth-shared-ts/account-mutation-env';
import {
  AUTH_PRIVACY,
  AUTH_REVOCATION_EVENT_TYPE,
  AUTH_REVOCATION_TOPIC,
  bearerAccountCache,
  deletedIdentity,
  isAuthRevocationEvent,
  publishAuthRevocation,
  registerAuthRevocationPublisher,
} from '@libs/auth-shared-ts/account-privacy';
import {
  BearerAuthResolver,
  clearBearerAccountCache,
  invalidateBearerAccountCache,
  invalidateBearerExternalUserCache,
} from '@libs/auth-shared-ts/bearer-resolve';
import {
  ANON_ID_HEADER,
  SessionAuth,
} from '@libs/auth-shared-ts/session-middleware';
import { AUTH_TABLES } from '@libs/auth-shared-ts/tables';
import { syntheticPopulationUsers } from '@libs/synthetic-population-shared-ts/tables';
import type { AuthServerPort } from '@pkgs/auth-root-shared-ts/auth-server-port';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import { OUTBOX_TABLES } from '@pkgs/outbox-shared-ts/tables';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';

const DEVICE_ID = '00000000-0000-4000-8000-000000000010';
const ACCOUNT_ID = '11111111-1111-4111-8111-111111111110';

const authServer: AuthServerPort = {
  provider: 'idp',
  verifySessionToken: () =>
    Promise.resolve({
      externalUserId: 'ext-alice',
      accountId: null,
      email: 'alice@example.test',
      expiresAt: null,
      authenticatedAt: null,
      synthetic: false,
    }),
  getUser: () => Promise.resolve(null),
  deleteUser: () => Promise.resolve(),
};

afterEach(() => {
  clearBearerAccountCache();
  registerAuthRevocationPublisher(null);
});

async function openSeededDb() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...AUTH_TABLES, ...OUTBOX_TABLES, syntheticPopulationUsers])
  );
  await db.run(sql`INSERT INTO auth_users (id) VALUES (${ACCOUNT_ID})`);
  await db.run(
    sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
        VALUES (${'idp:ext-alice'}, ${ACCOUNT_ID}, ${'idp'}, ${'ext-alice'})`
  );
  await db.run(
    sql`INSERT INTO auth_account_devices (id, user_id, device_id)
        VALUES (${'dev-link'}, ${ACCOUNT_ID}, ${DEVICE_ID})`
  );
  return db;
}

function countingClient(db: SqlClient) {
  let statements = 0;
  const client = new Proxy(db, {
    get(target, property) {
      if (property !== 'query') return Reflect.get(target, property, target);
      return async (statement: Parameters<SqlClient['query']>[0]) => {
        statements += 1;
        return target.query(statement);
      };
    },
  });
  return { client, statements: () => statements };
}

test('AUTH_PRIVACY.withdraw immediately invalidates both scoped and unscoped bearer caches and publishes a revocation event', async () => {
  const db = await openSeededDb();
  const published: Array<{ readonly topic: string; readonly data: unknown }> =
    [];
  const unregister = registerAuthRevocationPublisher({
    publish: (topic, data) => {
      published.push({ topic, data });
    },
  });
  try {
    const ports = createHarnessAdapters({ seed: 1, startMs: 10_000 });
    const time = { clock: ports.clock, createId: ports.createId };
    const dbScope = createPostgresDbScope('withdraw_cache_test');
    const scopedDb = Object.assign(Object.create(db), { dbScope });

    const firstUnscoped = await new BearerAuthResolver(
      db,
      authServer,
      time
    ).buildAppAuthContext('tok', DEVICE_ID);
    const firstScoped = await new BearerAuthResolver(
      scopedDb,
      authServer,
      time
    ).buildAppAuthContext('tok', DEVICE_ID);
    expect(firstUnscoped).toMatchObject({ 'auth/account-id': ACCOUNT_ID });
    expect(firstScoped).toMatchObject({ 'auth/account-id': ACCOUNT_ID });

    const env = {
      ...accountMutationEnv(ACCOUNT_ID, ports),
      deviceId: DEVICE_ID,
    };
    await AUTH_PRIVACY.withdraw({ tx: db, env });

    expect(
      await new BearerAuthResolver(db, authServer, time).buildAppAuthContext(
        'tok',
        DEVICE_ID
      )
    ).toBeNull();
    expect(
      await new BearerAuthResolver(
        scopedDb,
        authServer,
        time
      ).buildAppAuthContext('tok', DEVICE_ID)
    ).toBeNull();

    expect(published).toHaveLength(1);
    expect(published[0]?.topic).toBe(AUTH_REVOCATION_TOPIC(ACCOUNT_ID));
    expect(isAuthRevocationEvent(published[0]?.data)).toBe(true);
    expect(published[0]?.data).toEqual({
      type: AUTH_REVOCATION_EVENT_TYPE,
      accountId: ACCOUNT_ID,
      reason: 'account_withdrawn',
      issuedAtMs: 10_000,
    });
  } finally {
    unregister();
    await db.disconnect();
  }
});

test('sensitive mutation requests bypass the bearer cache and always perform an authoritative DB check', async () => {
  const db = await openSeededDb();
  try {
    const ports = createHarnessAdapters({ seed: 2, startMs: 20_000 });
    const time = { clock: ports.clock, createId: ports.createId };
    const counted = countingClient(db);
    const sessionAuth = new SessionAuth(authServer, time);
    const headers = {
      Authorization: 'Bearer tok',
      [ANON_ID_HEADER]: DEVICE_ID,
    };

    const read1 = await sessionAuth.resolveAuthContext(
      counted.client,
      new Request('http://api.test/api/queries', { method: 'POST', headers })
    );
    expect(read1).toMatchObject({ 'auth/account-id': ACCOUNT_ID });
    expect(counted.statements()).toBe(1);

    const read2 = await sessionAuth.resolveAuthContext(
      counted.client,
      new Request('http://api.test/api/queries', { method: 'POST', headers })
    );
    expect(read2).toMatchObject({ 'auth/account-id': ACCOUNT_ID });
    expect(counted.statements()).toBe(1);

    await db.run(
      sql`UPDATE auth_users SET deleted_at = ${'2026-01-01T00:00:00.000Z'} WHERE id = ${ACCOUNT_ID}`
    );

    const mutationResult = await sessionAuth.resolveAuthContext(
      counted.client,
      new Request('http://api.test/api/mutations', { method: 'POST', headers })
    );
    expect(mutationResult).toEqual({ accountDeleted: true });

    const readAfterAuthoritative = await sessionAuth.resolveAuthContext(
      counted.client,
      new Request('http://api.test/api/queries', { method: 'POST', headers })
    );
    expect(readAfterAuthoritative['auth/account-id']).toBeUndefined();
  } finally {
    await db.disconnect();
  }
});

function delayedFirstQueryClient(db: SqlClient) {
  const gate = Promise.withResolvers<undefined>();
  let firstQueryEntered = false;
  let queryCount = 0;
  const client = new Proxy(db, {
    get(target, property) {
      if (property !== 'query') return Reflect.get(target, property, target);
      return async (statement: Parameters<SqlClient['query']>[0]) => {
        queryCount += 1;
        const result = await target.query(statement);
        if (queryCount === 1) {
          firstQueryEntered = true;
          await gate.promise;
        }
        return result;
      };
    },
  });
  return {
    client,
    entered: () => firstQueryEntered,
    count: () => queryCount,
    release: () => gate.resolve(undefined),
  };
}

test('invalidation during an in-flight lookup prevents stale repopulation and publisher errors still invalidate cache', async () => {
  const db = await openSeededDb();
  try {
    const ports = createHarnessAdapters({ seed: 3, startMs: 30_000 });
    const time = { clock: ports.clock, createId: ports.createId };
    const delayed = delayedFirstQueryClient(db);

    const pending = new BearerAuthResolver(
      delayed.client,
      authServer,
      time
    ).buildAppAuthContext('tok', DEVICE_ID);
    for (let i = 0; i < 10 && !delayed.entered(); i++) {
      await Promise.resolve();
    }
    const published = await publishAuthRevocation({
      publisher: {
        publish: () => Promise.reject(new Error('pubsub offline')),
      },
      accountId: ACCOUNT_ID,
      reason: 'session_revoked',
      now: ports.clock.now,
    });
    expect(published).toBe(false);
    delayed.release();
    await pending;

    const resolve = () =>
      new BearerAuthResolver(
        delayed.client,
        authServer,
        time
      ).buildAppAuthContext('tok', DEVICE_ID);
    await resolve();
    expect(delayed.count()).toBe(2);

    invalidateBearerExternalUserCache('ext-alice');
    await resolve();
    expect(delayed.count()).toBe(3);

    invalidateBearerAccountCache(ACCOUNT_ID);
    await resolve();
    expect(delayed.count()).toBe(4);
  } finally {
    await db.disconnect();
  }
});

test('registerAccountDeletionConsumers deletes external identity and invalidates bearer cache', async () => {
  const db = await openSeededDb();
  try {
    const ports = createHarnessAdapters({ seed: 4, startMs: 40_000 });
    const time = { clock: ports.clock, createId: ports.createId };
    const deleted: string[] = [];
    const port: AuthServerPort = {
      ...authServer,
      erasableTables: ['custom_auth_sessions'],
      deleteUser: (externalId) =>
        new Promise<void>((resolve) => {
          deleted.push(externalId);

          resolve();
        }),
    };
    const resolver = new BearerAuthResolver(db, port, time);
    expect(await resolver.buildAppAuthContext('tok', DEVICE_ID)).toMatchObject({
      'auth/account-id': ACCOUNT_ID,
    });

    await db.run(
      sql`UPDATE auth_users SET deleted_at = ${'2026-01-01T00:00:00.000Z'} WHERE id = ${ACCOUNT_ID}`
    );

    const registry = new OutboxConsumerRegistry();
    registerAccountDeletionConsumers(registry, port);
    const plainRegistry = new OutboxConsumerRegistry();
    registerAccountDeletionConsumers(plainRegistry, authServer);

    const env = {
      ...accountMutationEnv(ACCOUNT_ID, ports),
      deviceId: DEVICE_ID,
    };
    await new Outbox({ tx: db, env }).send({
      id: ports.createId(),
      message: deletedIdentity({ externalId: 'ext-alice' }),
    });
    await drainOutbox({
      db,
      clock: ports.clock,
      createId: ports.createId,
      registry,
    });

    expect(deleted).toEqual(['ext-alice']);
    expect(await resolver.buildAppAuthContext('tok', DEVICE_ID)).toBeNull();
  } finally {
    await db.disconnect();
  }
});

test('GET requests reuse bearer cache while non-POST mutations perform authoritative DB checks', async () => {
  const db = await openSeededDb();
  try {
    const ports = createHarnessAdapters({ seed: 5, startMs: 50_000 });
    const time = { clock: ports.clock, createId: ports.createId };
    const counted = countingClient(db);
    const sessionAuth = new SessionAuth(authServer, time);
    const headers = {
      Authorization: 'Bearer tok',
      [ANON_ID_HEADER]: DEVICE_ID,
    };

    const get1 = await sessionAuth.resolveAuthContext(
      counted.client,
      new Request('http://api.test/api/queries', { method: 'GET', headers })
    );
    expect(get1).toMatchObject({ 'auth/account-id': ACCOUNT_ID });
    expect(counted.statements()).toBe(1);

    const get2 = await sessionAuth.resolveAuthContext(
      counted.client,
      new Request('http://api.test/api/queries', { method: 'GET', headers })
    );
    expect(get2).toMatchObject({ 'auth/account-id': ACCOUNT_ID });
    expect(counted.statements()).toBe(1);

    await db.run(
      sql`UPDATE auth_users SET deleted_at = ${'2026-01-01T00:00:00.000Z'} WHERE id = ${ACCOUNT_ID}`
    );

    const del = await sessionAuth.resolveAuthContext(
      counted.client,
      new Request('http://api.test/api/items/1', { method: 'DELETE', headers })
    );
    expect(del).toEqual({});
    expect(counted.statements()).toBe(3);
  } finally {
    await db.disconnect();
  }
});

test('bearer cache guards empty IDs, evicts local external users, and validates revocation events', async () => {
  const db = await openSeededDb();
  try {
    const now = () => 1_000;
    expect(isAuthRevocationEvent(null)).toBe(false);
    expect(isAuthRevocationEvent('invalid')).toBe(false);
    expect(
      await publishAuthRevocation({ accountId: '', reason: 'signed_out' })
    ).toBe(false);

    invalidateBearerAccountCache('');
    invalidateBearerExternalUserCache('');

    const binding = bearerAccountCache.bindingFor(
      db,
      'idp',
      'ext-alice',
      'alice@example.test'
    );
    const entry = {
      accountId: ACCOUNT_ID,
      externalUserId: 'ext-alice',
      populationAddress: false,
      readSeq: bearerAccountCache.currentSeq(),
    };
    bearerAccountCache.write(binding.cache, binding.key, entry, now);
    bearerAccountCache.write(
      binding.cache,
      binding.key,
      { ...entry, populationAddress: true },
      now
    );
    expect(
      bearerAccountCache.read(binding.cache, binding.key, now)
    ).not.toBeNull();

    invalidateBearerExternalUserCache('ext-alice', db);
    expect(binding.cache.has(binding.key)).toBe(false);

    const seqBeforeClear = bearerAccountCache.currentSeq();
    bearerAccountCache.write(
      binding.cache,
      binding.key,
      { ...entry, readSeq: seqBeforeClear },
      now
    );
    clearBearerAccountCache();
    expect(bearerAccountCache.read(binding.cache, binding.key, now)).toBeNull();
  } finally {
    await db.disconnect();
  }
});

test('bearer cache enforces entry and invalidation capacity bounds', async () => {
  const db = await openSeededDb();
  try {
    const now = () => 1_000;
    const binding = bearerAccountCache.bindingFor(db, 'idp', 'ext-0', null);
    const freshSeq = bearerAccountCache.currentSeq();
    for (let i = 0; i <= 2_048; i++) {
      bearerAccountCache.write(
        binding.cache,
        `idp\0ext-${i}\0`,
        {
          accountId: `acct-${i}`,
          externalUserId: `ext-${i}`,
          populationAddress: false,
          readSeq: freshSeq,
        },
        now
      );
    }
    expect(binding.cache.size).toBe(2_048);
    expect(binding.cache.has('idp\0ext-0\0')).toBe(false);

    for (let i = 0; i <= 2_048; i++) {
      invalidateBearerAccountCache(`evict-${i}`);
    }
    expect(
      bearerAccountCache.read(binding.cache, 'idp\0ext-2048\0', now)
    ).toBeNull();
  } finally {
    await db.disconnect();
  }
});
