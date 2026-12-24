import { expect, test } from 'bun:test';
import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';
import { registerAccountDeletionConsumers } from '@product/auth-shared/account-deletion-consumers';
import { deletedIdentity } from '@product/auth-shared/account-privacy';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';

const vendorUsers = defineTable({
  domain: 'vendor',
  name: 'vendor_users',
  columns: { label: 'text' },
});
const vendorSchema = registerTables([vendorUsers]);

function vendorPort(erasableTables?: readonly string[]): AuthServerPort {
  return {
    provider: 'vendor',
    ...(erasableTables === undefined ? {} : { erasableTables }),
    verifySessionToken: () => Promise.resolve(null),
    getUser: () => Promise.resolve(null),
    deleteUser: async (externalUserId, tx) => {
      await tx.run(
        sql`DELETE FROM vendor_users WHERE vendor_users.id = ${externalUserId}`
      );
    },
  };
}

async function usersLeftAfterDeletion(
  port: AuthServerPort
): Promise<readonly string[]> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileOutbox(db);
    for (const schema of [vendorSchema, syncEngineServerSchema])
      await reconcileSqliteSchema(db, schema);
    await db.run(
      sql`INSERT INTO vendor_users (id, label) VALUES (${'alice-vendor-id'}, ${'alice'})`
    );
    const env = { now: () => new Date(0), createId: () => 'deletion' };
    await new Outbox({ tx: db, env }).send({
      id: 'deletion',
      message: deletedIdentity({ externalId: 'alice-vendor-id' }),
    });
    const consumerRegistry = new OutboxConsumerRegistry();
    registerAccountDeletionConsumers(consumerRegistry, port);
    await drainAndNotifyOutbox({
      db,
      clock: { now: () => 0 },
      createId: env.createId,
      objectStore: new ObjectStoreImplInMemory(),
      consumerRegistry,
    });
    const rows = await db.query(
      sql<{ id: string }>`SELECT id FROM vendor_users`
    );
    return rows.map((row) => row.id);
  } finally {
    await db.disconnect();
  }
}

// regression: account-erasure-refused-by-delivery-guard
test('a deleted account is erased from the provider tables its delivery declares', async () => {
  expect(await usersLeftAfterDeletion(vendorPort(['vendor_users']))).toEqual(
    []
  );
});

test('a delivery still cannot hard delete a table it did not declare', async () => {
  expect(await usersLeftAfterDeletion(vendorPort())).toEqual([
    'alice-vendor-id',
  ]);
});
