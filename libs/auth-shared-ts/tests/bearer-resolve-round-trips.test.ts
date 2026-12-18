import { expect, test } from 'bun:test';
import { BearerAuthResolver } from '@libs/auth-shared-ts/bearer-resolve';
import { authExternalAccounts, authUsers } from '@libs/auth-shared-ts/tables';
import { syntheticPopulationUsers } from '@libs/synthetic-population-shared-ts/tables';
import type { AuthServerPort } from '@pkgs/auth-root-shared-ts/auth-server-port';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';

const DEVICE_ID = '00000000-0000-4000-8000-000000000001';

const authServer: AuthServerPort = {
  provider: 'idp',
  verifySessionToken: async () => ({
    externalUserId: 'external-player',
    accountId: null,
    email: 'player@example.test',
    expiresAt: null,
    authenticatedAt: null,
    synthetic: false,
  }),
  getUser: async () => null,
  deleteUser: async () => {},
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
