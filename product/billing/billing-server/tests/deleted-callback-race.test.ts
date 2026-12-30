import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineExternalEvents } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BillingApp } from '@product/billing-server/billing-app';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { interleaveFirstTransaction } from './interleave-first-transaction';

const ACCOUNT = '11111111-1111-4111-8111-111111111106';
const CONFIRMED = '2026-10-01T00:00:00.000Z';

function lateSubscriptionProvider(): SubscriptionBilling {
  return {
    provider: 'stub',
    startCheckout: async () => ({
      kind: 'checkout',
      customerId: 'cus_alice',
      url: 'https://pay.test',
    }),
    openPortal: async () => ({ url: 'https://pay.test' }),
    cancelSubscription: async () => {},
    refundPayment: async () => {},
    readSubscription: async () => null,
    listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
    readPaidCheckout: async () => null,
    readCallback: async () => ({
      kind: 'subscription',
      provider: 'stub',
      customerId: 'cus_alice',
      subscriptionId: 'sub_late',
      offerPriceKey: null,
      subscription: {
        status: 'active',
        periodEndMs: null,
        endsAtPeriodEnd: false,
      },
    }),
    closeCheckouts: async () => null,
    readLiveSubscription: async () => null,
    readPayments: async () => [],
  };
}

test('deletion committed after a callback reads the account prevents revival', async () => {
  // regression: deleted-subscription-callback-race
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([
        ...AUTH_TABLES,
        ...BILLING_TABLES,
        syncEngineExternalEvents,
      ])
    );
    const ports = createHarnessAdapters({ seed: 6 });
    await db.run(
      sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id) VALUES (${'customer-link'}, ${ACCOUNT}, ${'billing:stub'}, ${'cus_alice'})`
    );
    const interleaved = interleaveFirstTransaction(db, async () => {
      await db.run(
        sql`INSERT INTO billing_account_closures (id, account_id, provider, subscription_id, customer_id, confirmed_at, cancellation_status) VALUES (${'stub:sub_original'}, ${ACCOUNT}, ${'stub'}, ${'sub_original'}, ${'cus_alice'}, ${CONFIRMED}, ${'complete'})`
      );
    });
    const notified: string[] = [];
    const app = new BillingApp({
      getSqlClient: () => interleaved.db,
      clock: ports.clock,
      createId: ports.createId,
      log: createNoopLogger(),
      billing: createSubscriptionProviders({
        all: [lateSubscriptionProvider()],
        checkout: 'stub',
      }),
      notifyUser: async (id) => {
        notified.push(id);
      },
    }).build();
    const response = await app.request('/billing/callback/stub', {
      method: 'POST',
      body: '{}',
    });
    expect(response.status).toBe(200);
    expect(interleaved.fired()).toBe(true);
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM billing_subscriptions WHERE account_id = ${ACCOUNT} AND deleted_at IS NULL`
      )
    ).toEqual([]);
    expect(notified).toEqual([]);
  } finally {
    await db.disconnect();
  }
});
