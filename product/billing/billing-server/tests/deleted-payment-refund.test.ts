import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineExternalEvents } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BillingApp } from '@product/billing-server/billing-app';
import { BILLING_TABLES } from '@product/billing-shared/tables';

const CONFIRMED = '2026-10-01T00:00:00.000Z';

function partiallyRefundedProvider(onRefund: () => void): SubscriptionBilling {
  return {
    provider: 'stub',
    startCheckout: async () => ({
      kind: 'checkout',
      customerId: 'cus_alice',
      url: 'https://pay.test',
    }),
    openPortal: async () => ({ url: 'https://pay.test' }),
    cancelSubscription: async () => {},
    refundPayment: async () => {
      onRefund();
    },
    readSubscription: async () => null,
    listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
    readPaidCheckout: async () => null,
    readCallback: async () => ({
      kind: 'payments',
      provider: 'stub',
      customerId: 'cus_alice',
      paidAtMs: Date.parse(CONFIRMED),
    }),
    closeCheckouts: async () => null,
    readLiveSubscription: async () => null,
    readPayments: async () => [
      {
        id: 'late-payment',
        paidAtMs: Date.parse(CONFIRMED),
        amountMinor: 999,
        currency: 'USD',
        refundedMinor: 399,
      },
    ],
  };
}

async function seedPendingClosure(db: SqlClient): Promise<void> {
  await db.run(
    sql`INSERT INTO billing_account_closures (id, account_id, provider, subscription_id, customer_id, confirmed_at, cancellation_status) VALUES (${'stub:sub_alice'}, ${'alice'}, ${'stub'}, ${'sub_alice'}, ${'cus_alice'}, ${CONFIRMED}, ${'pending'})`
  );
}

function appFor(
  db: SqlClient,
  provider: SubscriptionBilling,
  ports: ReturnType<typeof createHarnessAdapters>
) {
  return new BillingApp({
    getSqlClient: () => db,
    clock: ports.clock,
    createId: ports.createId,
    log: createNoopLogger(),
    billing: createSubscriptionProviders({ all: [provider], checkout: 'stub' }),
    notifyUser: async () => {},
  })
    .build()
    .onError((error, ctx) => ctx.json({ error: error.message }, 500));
}

test('a partial or pending refund does not complete withdrawal', async () => {
  // regression: deleted-payment-refund-incomplete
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
    await reconcileOutbox(db);
    const ports = createHarnessAdapters({ seed: 7 });
    await seedPendingClosure(db);
    let refunds = 0;
    const provider = partiallyRefundedProvider(() => {
      refunds++;
    });
    const app = appFor(db, provider, ports);
    const response = await app.request('/billing/callback/stub', {
      method: 'POST',
      body: '{}',
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect(
      await db.query(
        sql<{
          status: string;
          last_error: string | null;
        }>`SELECT status, last_error FROM sync_engine_external_events`
      )
    ).toEqual([
      { status: 'received', last_error: 'Payment return is still pending.' },
    ]);
    expect(refunds).toBe(1);
    expect(
      await db.query(
        sql<{
          cancellation_status: string;
        }>`SELECT cancellation_status FROM billing_account_closures WHERE id = ${'stub:sub_alice'}`
      )
    ).toEqual([{ cancellation_status: 'pending' }]);
  } finally {
    await db.disconnect();
  }
});
