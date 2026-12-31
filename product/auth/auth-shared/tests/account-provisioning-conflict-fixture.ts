import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AnonUserService } from '@product/auth-shared/anon-user-service';
import { EnsureInternalAccountUseCase } from '@product/auth-shared/ensure-internal-account-use-case';
import { AUTH_TABLES } from '@product/auth-shared/tables';

const AUTH: AuthServerPort = {
  provider: 'idp',
  verifySessionToken: async () => null,
  getUser: async () => null,
  deleteUser: async () => {},
};

export async function provisioningHost(
  failures: readonly unknown[],
  rivalWins = false
) {
  const db = SqlClientImplBunSqlite.open(':memory:');
  const time = createHarnessAdapters({ seed: 1 });
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...AUTH_TABLES, ...OUTBOX_TABLES])
  );
  const { userId } = await new AnonUserService(db, time).ensureForDevice({
    deviceId: 'f362fe7c-d338-4893-b6f9-6654cc3b746d',
  });
  const args = { externalUserId: 'idp-alice', upgradeUserId: userId };
  let attempts = 0;
  const wrapper: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (q) => db.query(q),
    run: (q) => db.run(q),
    prepare: (q) => db.prepare(q),
    transaction: async (fn) => {
      const attempt = attempts++;
      try {
        return await db.transaction(async (tx) => {
          const value = await fn(tx);
          if (attempt < failures.length) throw failures[attempt];
          return value;
        });
      } catch (error) {
        if (rivalWins && attempt === 0)
          await new EnsureInternalAccountUseCase(db, time, AUTH).execute(args);
        throw error;
      }
    },
  };
  return {
    db,
    userId,
    attempts: () => attempts,
    execute: (extra: { readonly synthetic?: boolean } = {}) =>
      new EnsureInternalAccountUseCase(wrapper, time, AUTH).execute({
        ...args,
        ...extra,
      }),
  };
}
