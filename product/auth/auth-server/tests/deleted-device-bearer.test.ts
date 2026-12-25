import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AnonUserService } from '@product/auth-shared/anon-user-service';
import { appAuth } from '@product/auth-shared/auth-context';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import { AUTH_TABLES } from '@product/auth-shared/tables';

function freshProofAuthServer(): AuthServerPort {
  return {
    provider: 'idp',
    verifySessionToken: (token) =>
      Promise.resolve(
        token === 'fresh-proof'
          ? {
              externalUserId: 'new-alice-identity',
              accountId: null,
              email: null,
              expiresAt: null,
              authenticatedAt: new Date('2026-10-01T00:00:00.000Z'),
            }
          : null
      ),
    getUser: async () => null,
    deleteUser: async () => {},
  };
}

function bearerRequest(
  device: string,
  token: string,
  path = 'mutations'
): Request {
  return new Request(`http://test/api/${path}`, {
    method: 'POST',
    headers: { 'x-anon-id': device, Authorization: `Bearer ${token}` },
  });
}

test('stale deletion proof is rejected after the install gains a new anonymous owner; fresh proof works', async () => {
  // regression: deleted-device-bearer-rebound
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...AUTH_TABLES, ...OUTBOX_TABLES])
    );
    const ports = createHarnessAdapters({ seed: 47 });
    const users = new AnonUserService(db, ports);
    const device = '11111111-1111-4111-8111-111111111147';
    const original = await users.ensureForDevice({ deviceId: device });
    await users.clearUserAnonFlag(original.userId, ports.clock.now);
    await db.run(
      sql`INSERT INTO auth_account_devices (id, user_id, device_id, created_at, updated_at) VALUES (${'historical-alice-device'}, ${original.userId}, ${device}, ${'2026-09-30T00:00:00.000Z'}, ${'2026-09-30T00:00:00.000Z'})`
    );
    await db.run(
      sql`UPDATE auth_users SET deleted_at = ${'2026-10-01T00:00:00.000Z'} WHERE id = ${original.userId}`
    );
    await db.run(
      sql`UPDATE auth_devices SET deleted_at = ${'2026-10-01T00:00:00.000Z'} WHERE id = ${device}`
    );
    const replacement = await users.ensureForDevice({ deviceId: device });
    expect(replacement.userId).not.toBe(original.userId);
    const auth = new SessionAuth(freshProofAuthServer(), ports);
    expect(
      await auth.resolveAuthContext(db, bearerRequest(device, 'deleted-proof'))
    ).toEqual({ accountDeleted: true });
    expect(
      appAuth(
        await auth.resolveAuthContext(
          db,
          bearerRequest(device, 'deleted-proof', 'query')
        )
      )
    ).toMatchObject({ accountId: replacement.userId });
    expect(
      appAuth(
        await auth.resolveAuthContext(db, bearerRequest(device, 'fresh-proof'))
      )
    ).toMatchObject({ accountId: replacement.userId });
  } finally {
    await db.disconnect();
  }
});
