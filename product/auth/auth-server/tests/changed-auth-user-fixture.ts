import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { AuthIdentity } from '@platform/sign-in-shared/auth-identity';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { AuthUser } from '@platform/sign-in-shared/auth-user';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { LinkedIdentityMirror } from '@product/auth-server/linked-identity-mirror';
import { AccountDeviceMembership } from '@product/auth-shared/account-device-membership';
import { AnonUserService } from '@product/auth-shared/anon-user-service';
import { AUTH_TABLES } from '@product/auth-shared/tables';

export const PHONE = '11111111-1111-4111-8111-111111111111';
export const TABLET = '22222222-2222-4222-8222-222222222222';
export const EXTERNAL_USER = 'ext_bob';

export const APPLE: AuthIdentity = {
  provider: 'apple',
  providerUserId: 'apple-sub-bob',
  email: 'bob@icloud.com',
  emailVerified: true,
  isPrivateEmail: false,
  emailForwarding: true,
  name: 'Bob',
  linkedAt: '2024-06-01T00:00:00.000Z',
  lastSignInAt: null,
};

export const GOOGLE: AuthIdentity = {
  ...APPLE,
  provider: 'google',
  providerUserId: 'google-sub-bob',
  email: 'bob@gmail.com',
};

export function authServerListing(
  identities: readonly AuthIdentity[]
): AuthServerPort {
  const user: AuthUser = {
    externalUserId: EXTERNAL_USER,
    email: null,
    displayName: null,
    avatarUrl: null,
    identities,
  };
  return {
    provider: 'idp',
    deleteUser: () =>
      Promise.reject(new Error('deleteUser is outside this fixture')),
    verifySessionToken: async () => null,
    getUser: async () => user,
  };
}

export async function openChangedAuthUser() {
  const adapters = createHarnessAdapters({ seed: 1 });
  const time = { now: adapters.clock.now, createId: adapters.createId };
  const db: SqlClient = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(db, registerTables([...AUTH_TABLES]));
  await reconcileOutbox(db);
  const anonUsers = new AnonUserService(db, adapters);

  async function bobOnTwoDevices(): Promise<string> {
    const { userId: account } = await anonUsers.ensureForDevice({
      deviceId: PHONE,
    });
    await anonUsers.clearUserAnonFlag(account, time.now);
    await db.run(sql<void>`
      INSERT INTO auth_external_accounts (id, user_id, provider, external_id, metadata, created_at)
      VALUES (${`idp:${EXTERNAL_USER}`}, ${account}, 'idp', ${EXTERNAL_USER}, '{}', ${new Date(time.now()).toISOString()})
    `);
    await new LinkedIdentityMirror(db, time).mirror(account, [APPLE]);
    const devices = new AccountDeviceMembership(db, time);
    for (const deviceId of [PHONE, TABLET]) {
      await devices.move({
        deviceId,
        fromAccountId: null,
        toUserId: account,
        toIsAccount: true,
      });
    }
    return account;
  }

  async function signedInDevices(
    accountId: string
  ): Promise<readonly string[]> {
    const rows = await db.query(sql<{ readonly device_id: string }>`
      SELECT device_id FROM auth_account_devices
      WHERE user_id = ${accountId} AND deleted_at IS NULL
      ORDER BY device_id
    `);
    return rows.map((row) => row.device_id);
  }

  return {
    db,
    adapters,
    time,
    anonUsers,
    bobOnTwoDevices,
    signedInDevices,
  };
}
