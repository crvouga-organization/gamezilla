import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { registerBillingPrivacyConsumers } from '@product/billing-server/account-privacy-consumers';
import {
  BILLING_PRIVACY,
  closeAccountSubscription,
} from '@product/billing-shared/account-privacy';
import { SUBSCRIPTION_DELIVERY } from '@product/billing-shared/durable-billing-ids';
import { BILLING_TABLES } from '@product/billing-shared/tables';

function provider(canceled: string[]): SubscriptionBilling {
  return {
    provider: 'stub',
    startCheckout: async () => ({
      kind: 'checkout',
      customerId: 'cus_x',
      url: 'https://pay.test',
    }),
    openPortal: async () => ({ url: 'https://pay.test' }),
    cancelSubscription: async (id) => {
      canceled.push(id);
    },
    refundPayment: async () => {},
    readCallback: async () => ({ kind: 'ignored' }),
    readSubscription: async () => null,
    listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
    readPaidCheckout: async () => null,
    closeCheckouts: async () => null,
    readLiveSubscription: async () => null,
    readPayments: async () => [],
  };
}

function withdrawalEnv(ports: ReturnType<typeof createHarnessAdapters>) {
  const now = () => new Date(ports.clock.now());
  return {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'phone',
    isAnon: false,
    now,
    serverNow: now,
    createId: ports.createId,
  };
}

async function seedAliceSubscription(db: SqlClient): Promise<void> {
  await db.run(
    sql`INSERT INTO billing_subscriptions (id, account_id, provider, provider_subscription_id, price_key, status, current_period_end, cancel_at_period_end, credit_cents) VALUES (${'stub:sub_alice'}, ${'alice'}, ${'stub'}, ${'sub_alice'}, ${'monthly'}, ${'active'}, ${'2026-11-01T00:00:00.000Z'}, ${0}, ${250})`
  );
}

async function closeEventPayload(db: SqlClient): Promise<unknown> {
  const events = await db.query(
    sql<{
      payload: unknown;
    }>`SELECT payload FROM outbox_events WHERE type = ${closeAccountSubscription.type}`
  );
  expect(events).toHaveLength(1);
  const raw = events[0]?.payload;
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

function closeConsumer(canceled: string[]) {
  const registry = new OutboxConsumerRegistry();
  registerBillingPrivacyConsumers(
    registry,
    createSubscriptionProviders({
      all: [provider(canceled)],
      checkout: 'stub',
    })
  );
  return registry.get(SUBSCRIPTION_DELIVERY.close);
}

test('a subscription without its customer link never blocks account deletion', async () => {
  // regression: deletion-blocked-by-missing-customer-link
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...AUTH_TABLES, ...BILLING_TABLES])
    );
    await reconcileOutbox(db);
    const ports = createHarnessAdapters({ seed: 11 });
    await seedAliceSubscription(db);
    await db.transaction((tx) =>
      BILLING_PRIVACY.withdraw({ tx, env: withdrawalEnv(ports) })
    );
    expect(
      await db.query(
        sql<{
          customer_id: string | null;
          cancellation_status: string;
        }>`SELECT customer_id, cancellation_status FROM billing_account_closures WHERE account_id = ${'alice'}`
      )
    ).toEqual([{ customer_id: null, cancellation_status: 'pending' }]);

    const canceled: string[] = [];
    const close = closeConsumer(canceled);
    const payload = await closeEventPayload(db);
    expect(closeAccountSubscription.validatePayload(payload)).toBe(true);
    expect(payload).toMatchObject({
      subscriptionId: 'sub_alice',
      customerId: null,
    });
    await expect(
      db.transaction((tx) =>
        Promise.resolve(
          close?.handler(
            { tx, clock: ports.clock, createId: ports.createId },
            payload
          )
        )
      )
    ).rejects.toThrow('cancellation is still pending');
    expect(canceled).toEqual(['sub_alice']);
    expect(
      await db.query(
        sql<{
          cancellation_status: string;
        }>`SELECT cancellation_status FROM billing_account_closures WHERE account_id = ${'alice'}`
      )
    ).toEqual([{ cancellation_status: 'pending' }]);
  } finally {
    await db.disconnect();
  }
});
