import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { Outbox } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { registerPrivacyConsumers } from '@product/account-privacy-server/privacy-consumers';
import { withdrawAccount } from '@product/account-privacy-shared/messages';
import { ACCOUNT_PRIVACY_TABLES } from '@product/account-privacy-shared/tables';
import { accountWithdrawalChanged } from '@product/app-module-shared/account-privacy';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { NO_ROOMS } from './privacy-request.fixture';

const NOW = Date.parse('2026-12-28T08:00:00.000Z');
const clock = { now: () => NOW };

async function openReceiptDb() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...ACCOUNT_PRIVACY_TABLES, ...AUTH_TABLES])
    );
    await reconcileOutbox(db);
    await db.run(sql`
      INSERT INTO profile_deletion_receipts (id, owner_id, cancellation_status)
      VALUES ('receipt', 'alice', 'pending')
    `);
    return db;
  } catch (error) {
    await db.disconnect();
    throw error;
  }
}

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
  const db = await openReceiptDb();
  try {
    await signedInOn(
      db,
      'laptop',
      ['alice', 'guest-of-laptop'],
      'guest-of-laptop'
    );
    await signedInOn(db, 'family-tablet', ['alice', 'bob'], 'bob');
    await signedInOn(db, 'old-phone', ['alice'], null);
    await signedInOn(db, 'work-laptop', ['carol'], 'carol');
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

test('withdrawal deletes the stored export while a payment cancellation is pending', async () => {
  const db = await openReceiptDb();
  try {
    const objectStore = new ObjectStoreImplInMemory();
    const key = 'privacy/exports/alice.json';
    await objectStore.put(
      key,
      new TextEncoder().encode('{}'),
      'application/json'
    );
    const registry = new OutboxConsumerRegistry();
    let cancelled = false;
    registerPrivacyConsumers(
      registry,
      [
        {
          name: 'payments',
          tables: ['payments'],
          snapshot: async () => ({}),
          withdrawalStatus: async () => (cancelled ? 'complete' : 'pending'),
          withdraw: async () => undefined,
          erase: async () => undefined,
        },
      ],
      NO_ROOMS
    );
    await syncOutboxSubscriptions(db, { clock, registry });
    let ids = 0;
    const createId = () => `id-${++ids}`;
    const outbox = new Outbox({
      tx: db,
      env: { now: () => new Date(NOW), createId },
    });
    const drainAndRead = async () => {
      await drainOutbox({ db, clock, createId, registry, objectStore });
      const [row] = await db.query(sql<{ cancellation_status: string }>`
        SELECT cancellation_status FROM profile_deletion_receipts WHERE owner_id = 'alice'
      `);
      return row?.cancellation_status;
    };
    await outbox.send({
      id: createId(),
      message: withdrawAccount({ accountId: 'alice' }),
    });
    expect(await drainAndRead()).toBe('pending');
    expect(await objectStore.head(key)).toBe(false);
    cancelled = true;
    await outbox.send({
      id: createId(),
      message: accountWithdrawalChanged({ accountId: 'alice' }),
    });
    expect(await drainAndRead()).toBe('complete');
  } finally {
    await db.disconnect();
  }
});
