import { expect, test } from 'bun:test';
import { BearerAuthResolver } from '@libs/auth-shared-ts/bearer-resolve';
import { authExternalAccounts, authUsers } from '@libs/auth-shared-ts/tables';
import { syntheticPopulationUsers } from '@libs/synthetic-population-shared-ts/tables';
import type { AuthServerPort } from '@pkgs/auth-root-shared-ts/auth-server-port';
import type { LinkedSessionAccount } from '@pkgs/auth-root-shared-ts/verified-session';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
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

function countingRoundTrips(db: SqlClient) {
  let inFlight = 0;
  let roundTrips = 0;
  let statements = 0;
  const client = new Proxy(db, {
    get(target, property) {
      if (property !== 'query') return Reflect.get(target, property, target);
      return async (statement: Parameters<SqlClient['query']>[0]) => {
        if (inFlight === 0) roundTrips += 1;
        statements += 1;
        inFlight += 1;
        try {
          return await target.query(statement);
        } finally {
          inFlight -= 1;
        }
      };
    },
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
