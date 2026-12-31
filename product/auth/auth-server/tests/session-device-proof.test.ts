import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AnonUserService } from '@product/auth-shared/anon-user-service';
import { appAuth } from '@product/auth-shared/auth-context';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import { AUTH_TABLES } from '@product/auth-shared/tables';

const DEVICE = '11111111-1111-4111-8111-111111111111';

async function openPhone() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...AUTH_TABLES, ...OUTBOX_TABLES])
  );
  const ports = createHarnessAdapters({ seed: 1 });
  const live = new Set<string>();
  const auth = new SessionAuth(
    {
      provider: 'idp',
      verifySessionToken: async (token) =>
        live.has(token)
          ? {
              externalUserId: token,
              accountId: null,
              email: null,
              expiresAt: null,
              authenticatedAt: null,
            }
          : null,
      getUser: async () => null,
      deleteUser: async () => {},
    },
    ports
  );
  return {
    [Symbol.asyncDispose]: () => db.disconnect(),
    live,
    ports,
    users: new AnonUserService(db, ports),
    sender: (path: string, headers: Readonly<Record<string, string>> = {}) =>
      auth.resolveAuthContext(
        db,
        new Request(`http://test/api/${path}`, {
          method: 'POST',
          headers: { 'x-anon-id': DEVICE, ...headers },
        })
      ),
  };
}

test('an install header cannot authenticate its signed-in owner', async () => {
  // regression: install-header-impersonated-account
  await using phone = await openPhone();
  const user = await phone.users.ensureForDevice({ deviceId: DEVICE });
  await phone.users.clearUserAnonFlag(user.userId, phone.ports.clock.now);
  expect(await phone.sender('query')).toEqual({});
});

test('a change that arrives after its sender signed out is not made for the guest who follows', async () => {
  // regression: late-change-made-for-the-next-guest
  await using phone = await openPhone();
  const bearer = { Authorization: 'Bearer alice' };
  await phone.users.ensureForDevice({ deviceId: DEVICE });
  phone.live.add('alice');
  const alice = appAuth(await phone.sender('mutations', bearer));
  expect(alice).toMatchObject({ isAnon: false });

  phone.live.delete('alice');
  const guest = await phone.users.ensureForDevice({ deviceId: DEVICE });
  expect(guest.userId).not.toBe(alice?.accountId ?? '');

  expect(await phone.sender('mutations', bearer)).toEqual({});
  expect(appAuth(await phone.sender('query', bearer))).toMatchObject({
    accountId: guest.userId,
  });
  expect(appAuth(await phone.sender('mutations'))).toMatchObject({
    accountId: guest.userId,
  });
});
