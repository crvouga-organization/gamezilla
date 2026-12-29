import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { registerPrivacyConsumers } from '@product/account-privacy-server/privacy-consumers';
import { ACCOUNT_PRIVACY_TABLES } from '@product/account-privacy-shared/tables';
import { accountWithdrawalChanged } from '@product/app-module-shared/account-privacy';
import { AUTH_TABLES } from '@product/auth-shared/tables';

const NOW = Date.parse('2026-12-28T08:00:00.000Z');
const clock = { now: () => NOW };

const unused = async (): Promise<never> => {
  throw new Error('these tests never reach a room');
};
const NO_ROOMS = {
  read: unused,
  hasAuthority: unused,
  setAvailability: unused,
  send: unused,
  disconnect: unused,
  sendAndDisconnect: unused,
  eraseIdentity: unused,
};

async function signedInOn(
  db: SqlClient,
  device: string,
  accounts: readonly string[],
  now: string | null
): Promise<void> {
  await db.run(
    sql`INSERT INTO auth_devices (id, user_id) VALUES (${device}, ${now})`
  );
  for (const account of accounts)
    await db.run(sql`
      INSERT INTO auth_account_devices (id, user_id, device_id)
      VALUES (${`${account}:${device}`}, ${account}, ${device})
    `);
}

async function toldWhenPaymentsStopped(account: string) {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...ACCOUNT_PRIVACY_TABLES, ...AUTH_TABLES])
    );
    await reconcileOutbox(db);
    await signedInOn(
      db,
      'laptop',
      ['alice', 'guest-of-laptop'],
      'guest-of-laptop'
    );
    await signedInOn(db, 'family-tablet', ['alice', 'bob'], 'bob');
    await signedInOn(db, 'old-phone', ['alice'], null);
    await signedInOn(db, 'work-laptop', ['carol'], 'carol');
    await db.run(sql`
      INSERT INTO profile_deletion_receipts (id, owner_id, cancellation_status)
      VALUES ('receipt', 'alice', 'pending')
    `);
    const registry = new OutboxConsumerRegistry();
    registerPrivacyConsumers(registry, [], NO_ROOMS);
    let ids = 0;
    const createId = () => `id-${++ids}`;
    await syncOutboxSubscriptions(db, { clock, registry });
    await new Outbox({
      tx: db,
      env: { now: () => new Date(NOW), createId },
    }).send({
      id: createId(),
      message: accountWithdrawalChanged({ accountId: account }),
    });
    const { notifyUserIds } = await drainOutbox({
      db,
      clock,
      createId,
      registry,
    });
    const receipts = await db.query(
      sql<{ cancellation_status: string }>`
        SELECT cancellation_status FROM profile_deletion_receipts
      `
    );
    return { notifyUserIds, receipts };
  } finally {
    await db.disconnect();
  }
}

// regression: deletion-receipt-news-only-reaches-the-deleted-account
test('the people now on the devices of a deleted account hear that its payments stopped', async () => {
  expect(await toldWhenPaymentsStopped('alice')).toEqual({
    notifyUserIds: ['alice', 'bob', 'guest-of-laptop'],
    receipts: [{ cancellation_status: 'complete' }],
  });
});

test('an account whose devices nobody else uses concerns only itself', async () => {
  expect(await toldWhenPaymentsStopped('carol')).toEqual({
    notifyUserIds: ['carol'],
    receipts: [{ cancellation_status: 'pending' }],
  });
});
