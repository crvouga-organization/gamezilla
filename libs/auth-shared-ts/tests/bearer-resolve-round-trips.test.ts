import { expect, test } from 'bun:test';
import {
  BearerAuthResolver,
  clearBearerAccountCache,
  invalidateBearerAccountCache,
} from '@libs/auth-shared-ts/bearer-resolve';
import { ensureDeviceMutation } from '@libs/auth-shared-ts/ensure-device-mutation';
import {
  authDevices,
  authExternalAccounts,
  authUsers,
} from '@libs/auth-shared-ts/tables';
import { syntheticPopulationUsers } from '@libs/synthetic-population-shared-ts/tables';
import type { AuthServerPort } from '@pkgs/auth-root-shared-ts/auth-server-port';
import type { LinkedSessionAccount } from '@pkgs/auth-root-shared-ts/verified-session';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';

const DEVICE_ID = '00000000-0000-4000-8000-000000000001';

const authServer: AuthServerPort = {
  provider: 'idp',
  verifySessionToken: () =>
    Promise.resolve({
      externalUserId: 'external-player',
      accountId: null,
      email: 'player@example.test',
      expiresAt: null,
      authenticatedAt: null,
      synthetic: false,
    }),
  getUser: () => Promise.resolve(null),
  deleteUser: () => Promise.resolve(),
};

function wrapSqlClient(db: SqlClient, query: SqlClient['query']): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query,
    run: (statement) => db.run(statement),
    transaction: (fn, mode) => db.transaction(fn, mode),
    prepare: (statement) => db.prepare(statement),
  };
}

function countingRoundTrips(db: SqlClient) {
  let inFlight = 0;
  let roundTrips = 0;
  let statements = 0;
  const client = wrapSqlClient(db, async (statement) => {
    if (inFlight === 0) roundTrips += 1;
    statements += 1;
    inFlight += 1;
    try {
      return await db.query(statement);
    } finally {
      inFlight -= 1;
    }
  });
  return {
    client,
    roundTrips: () => roundTrips,
    statements: () => statements,
  };
}

// regression: signed-in-load-waits-on-sequential-auth-lookups
test('a signed-in request reads its account and population in one database round trip', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([
        authUsers,
        authExternalAccounts,
        syntheticPopulationUsers,
      ])
    );
    await db.run(sql`INSERT INTO auth_users (id) VALUES (${'account'})`);
    await db.run(sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
      VALUES (${'link'}, ${'account'}, ${'idp'}, ${'external-player'})`);
    const counted = countingRoundTrips(db);

    const context = await new BearerAuthResolver(counted.client, authServer, {
      clock: { now: () => 0 },
      createId: () => 'unused',
    }).buildAppAuthContext('token', DEVICE_ID);

    expect(context).toMatchObject({
      'auth/account-id': 'account',
      'auth/telemetry-population': 'real',
    });
    expect(counted.roundTrips()).toBe(1);
  } finally {
    await db.disconnect();
  }
});

// regression: signed-in-load-queues-population-lookup-behind-account-lookup
test('a signed-in request answers account and population from one statement', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([
        authUsers,
        authExternalAccounts,
        syntheticPopulationUsers,
      ])
    );
    await db.run(sql`INSERT INTO auth_users (id) VALUES (${'account'})`);
    await db.run(sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
      VALUES (${'link'}, ${'account'}, ${'idp'}, ${'external-player'})`);
    await db.run(sql`INSERT INTO population_users (id, email, account_id)
      VALUES (${'bot'}, ${'player@example.test'}, ${'account'})`);
    const counted = countingRoundTrips(db);

    const context = await new BearerAuthResolver(counted.client, authServer, {
      clock: { now: () => 0 },
      createId: () => 'unused',
    }).buildAppAuthContext('token', DEVICE_ID);

    expect(context).toMatchObject({
      'auth/account-id': 'account',
      'auth/telemetry-population': 'synthetic',
    });
    expect(counted.statements()).toBe(1);
  } finally {
    await db.disconnect();
  }
});

function serverWithLinkedAccount(
  linkedAccount: LinkedSessionAccount | null,
  synthetic = false
): AuthServerPort {
  return {
    provider: 'idp',
    verifySessionToken: () =>
      Promise.resolve({
        externalUserId: 'external-player',
        accountId: null,
        email: 'player@example.test',
        expiresAt: null,
        authenticatedAt: null,
        synthetic,
        linkedAccount,
      }),
    getUser: () => Promise.resolve(null),
    deleteUser: () => Promise.resolve(),
  };
}

async function resolveWithoutSchema(server: AuthServerPort) {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    const counted = countingRoundTrips(db);
    const context = await new BearerAuthResolver(counted.client, server, {
      clock: { now: () => 0 },
      createId: () => 'unused',
    }).buildAppAuthContext('token', DEVICE_ID);
    return { context, statements: counted.statements() };
  } finally {
    await db.disconnect();
  }
}

test('a signed-in save uses the account already read with the session', async () => {
  const { context, statements } = await resolveWithoutSchema(
    serverWithLinkedAccount({
      accountId: 'account',
      deleted: false,
      populationAddress: false,
    })
  );

  expect(context).toMatchObject({
    'auth/account-id': 'account',
    'auth/telemetry-population': 'real',
  });
  expect(statements).toBe(0);
});

test('a joined population address is synthetic without another read', async () => {
  const { context, statements } = await resolveWithoutSchema(
    serverWithLinkedAccount({
      accountId: 'account',
      deleted: false,
      populationAddress: true,
    })
  );

  expect(context).toMatchObject({
    'auth/account-id': 'account',
    'auth/telemetry-population': 'synthetic',
  });
  expect(statements).toBe(0);
});

test('a monitor joined to a real address stays synthetic without another read', async () => {
  const { context, statements } = await resolveWithoutSchema(
    serverWithLinkedAccount(
      {
        accountId: 'account',
        deleted: false,
        populationAddress: false,
      },
      true
    )
  );

  expect(context).toMatchObject({
    'auth/telemetry-population': 'synthetic',
  });
  expect(statements).toBe(0);
});

test('a deleted account joined to the session is refused without another read', async () => {
  const { context, statements } = await resolveWithoutSchema(
    serverWithLinkedAccount({
      accountId: 'account',
      deleted: true,
      populationAddress: false,
    })
  );

  expect(context).toBeNull();
  expect(statements).toBe(0);
});

test('a joined account wins over a cached account from an earlier lookup', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([
        authUsers,
        authExternalAccounts,
        syntheticPopulationUsers,
      ])
    );
    await db.run(sql`INSERT INTO auth_users (id) VALUES (${'account'})`);
    await db.run(sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
      VALUES (${'link'}, ${'account'}, ${'idp'}, ${'external-player'})`);
    const counted = countingRoundTrips(db);
    const time = { clock: { now: () => 0 }, createId: () => 'unused' };
    await new BearerAuthResolver(
      counted.client,
      authServer,
      time
    ).buildAppAuthContext('token', DEVICE_ID);
    expect(counted.statements()).toBe(1);

    const context = await new BearerAuthResolver(
      counted.client,
      serverWithLinkedAccount({
        accountId: 'joined-account',
        deleted: false,
        populationAddress: false,
      }),
      time
    ).buildAppAuthContext('token', DEVICE_ID);

    expect(context).toMatchObject({
      'auth/account-id': 'joined-account',
      'auth/telemetry-population': 'real',
    });
    expect(counted.statements()).toBe(1);
  } finally {
    await db.disconnect();
  }
});

async function openSeededBearerDb() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([authUsers, authExternalAccounts, syntheticPopulationUsers])
  );
  await db.run(sql`INSERT INTO auth_users (id) VALUES (${'account'})`);
  await db.run(sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
    VALUES (${'link'}, ${'account'}, ${'idp'}, ${'external-player'})`);
  return db;
}

test('scoped bearer resolution hits cache across distinct request SqlClients with zero DB queries and respects invalidation and TTL', async () => {
  clearBearerAccountCache();
  const db = await openSeededBearerDb();
  try {
    let nowMs = 1_000;
    const time = { clock: { now: () => nowMs }, createId: () => 'unused' };
    const dbScope = createPostgresDbScope('bearer_cache_test');
    const resolveFreshClient = async () => {
      const counted = countingRoundTrips(db);
      const client = { ...counted.client, dbScope };
      const ctx = await new BearerAuthResolver(
        client,
        authServer,
        time
      ).buildAppAuthContext('token', DEVICE_ID);
      return { ctx, statements: counted.statements() };
    };

    const req1 = await resolveFreshClient();
    expect(req1.ctx).toMatchObject({
      'auth/account-id': 'account',
      'auth/telemetry-population': 'real',
    });
    expect(req1.statements).toBe(1);

    const req2 = await resolveFreshClient();
    expect(req2.ctx).toMatchObject({
      'auth/account-id': 'account',
      'auth/telemetry-population': 'real',
    });
    expect(req2.statements).toBe(0);

    const isolatedCounted = countingRoundTrips(db);
    const isolatedClient = {
      ...isolatedCounted.client,
      dbScope: createPostgresDbScope('bearer_cache_test'),
    };
    await new BearerAuthResolver(
      isolatedClient,
      authServer,
      time
    ).buildAppAuthContext('token', DEVICE_ID);
    expect(isolatedCounted.statements()).toBe(1);

    invalidateBearerAccountCache('account');
    expect((await resolveFreshClient()).statements).toBe(1);

    nowMs += 60_000;
    expect((await resolveFreshClient()).statements).toBe(1);
  } finally {
    clearBearerAccountCache();
    await db.disconnect();
  }
});

test('ensureDeviceMutation skips UPDATE when fields are unchanged and last_seen_at is within 5 minutes', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables([authDevices]));
    let nowMs = Date.UTC(2026, 0, 1, 0, 0, 0);
    const snapshot = {
      platform: 'web',
      os_name: 'Linux',
      os_version: '6.0',
      device_model_name: null,
      device_brand: null,
      device_name: 'Browser',
      app_version: '1.0.0',
      app_build_number: '1',
      user_agent: 'Mozilla',
    };
    const runAt = (ms: number, snap = snapshot) => {
      nowMs = ms;
      return ensureDeviceMutation.run(
        {
          tx: db,
          env: {
            deviceId: DEVICE_ID,
            actorId: 'actor',
            accountId: 'actor',
            isAnon: false,
            now: () => new Date(nowMs),
            createId: () => 'unused',
          },
        },
        snap
      );
    };

    const readLastSeen = async () =>
      (
        await db.query(sql<{ last_seen_at: string }>`
          SELECT last_seen_at FROM auth_devices WHERE id = ${DEVICE_ID}
        `)
      )[0]?.last_seen_at;

    await runAt(nowMs);
    const firstSeen = await readLastSeen();
    expect(firstSeen).toBe(
      new Date(Date.UTC(2026, 0, 1, 0, 0, 0)).toISOString()
    );

    await runAt(nowMs + 60_000);
    expect(await readLastSeen()).toBe(firstSeen);

    await runAt(nowMs + 4 * 60_000);
    const refreshed = await readLastSeen();
    expect(refreshed).toBe(
      new Date(Date.UTC(2026, 0, 1, 0, 5, 0)).toISOString()
    );

    await runAt(nowMs + 10_000, { ...snapshot, app_version: '1.0.1' });
    expect(await readLastSeen()).toBe(
      new Date(Date.UTC(2026, 0, 1, 0, 5, 10)).toISOString()
    );
  } finally {
    await db.disconnect();
  }
});

test('resolveAccountId warms the account cache and buildAppAuthContext upgrades it with population', async () => {
  clearBearerAccountCache();
  const db = await openSeededBearerDb();
  try {
    const counted = countingRoundTrips(db);
    const time = { clock: { now: () => 1_000 }, createId: () => 'unused' };
    const resolver = new BearerAuthResolver(counted.client, authServer, time);

    expect(await resolver.resolveAccountId('token', DEVICE_ID)).toBe('account');
    expect(counted.statements()).toBe(1);

    const upgraded = await resolver.buildAppAuthContext('token', DEVICE_ID);
    expect(upgraded).toMatchObject({
      'auth/account-id': 'account',
      'auth/telemetry-population': 'real',
    });
    expect(counted.statements()).toBe(2);

    const cached = await resolver.buildAppAuthContext('token', DEVICE_ID);
    expect(cached).toMatchObject({
      'auth/account-id': 'account',
      'auth/telemetry-population': 'real',
    });
    expect(counted.statements()).toBe(2);
  } finally {
    clearBearerAccountCache();
    await db.disconnect();
  }
});

test('external account with empty user_id invalidates external user cache and resolves to null', async () => {
  clearBearerAccountCache();
  const db = await openSeededBearerDb();
  try {
    await db.run(
      sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id)
          VALUES (${'orphan'}, ${''}, ${'idp'}, ${'external-orphan'})`
    );
    const orphanServer: AuthServerPort = {
      ...authServer,
      verifySessionToken: () =>
        Promise.resolve({
          externalUserId: 'external-orphan',
          accountId: null,
          email: null,
          expiresAt: null,
          authenticatedAt: null,
          synthetic: false,
        }),
    };
    const resolver = new BearerAuthResolver(db, orphanServer, {
      clock: { now: () => 1_000 },
      createId: () => 'unused',
    });
    expect(await resolver.buildAppAuthContext('token', DEVICE_ID)).toBeNull();
  } finally {
    clearBearerAccountCache();
    await db.disconnect();
  }
});
