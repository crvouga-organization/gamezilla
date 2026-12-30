import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  Subscription,
  SubscriptionBilling,
} from '@platform/payments-shared/subscription';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  syncEngineExternalEvents,
  syncEngineServerSchema,
} from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BillingApp } from '@product/billing-server/billing-app';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { interleaveFirstTransaction } from './interleave-first-transaction';

const ACTIVE: Subscription = {
  status: 'active',
  periodEndMs: Date.UTC(2026, 11, 1),
  endsAtPeriodEnd: false,
};
const ENDED: Subscription = {
  status: 'ended',
  periodEndMs: Date.UTC(2026, 10, 8),
  endsAtPeriodEnd: false,
};

function subscriptionProvider(read: () => Subscription): SubscriptionBilling {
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
    readSubscription: async () => ({
      provider: 'stub',
      customerId: 'cus_alice',
      subscriptionId: 'sub_alice',
      offerPriceKey: null,
      subscription: read(),
    }),
    listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
    readPaidCheckout: async () => null,
    readCallback: async () => ({
      kind: 'subscription',
      provider: 'stub',
      customerId: 'cus_alice',
      subscriptionId: 'sub_alice',
      offerPriceKey: null,
      subscription: read(),
    }),
    closeCheckouts: async () => null,
    readLiveSubscription: async () => null,
    readPayments: async () => [],
  };
}

test('a callback read before a newer one committed never overwrites it', async () => {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([
        ...AUTH_TABLES,
        ...BILLING_TABLES,
        ...OUTBOX_TABLES,
        syncEngineExternalEvents,
      ])
    );
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const ports = createHarnessAdapters({ seed: 7 });
    const account = '11111111-1111-4111-8111-111111111107';
    await db.run(
      sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id) VALUES (${'customer-link'}, ${account}, ${'billing:stub'}, ${'cus_alice'})`
    );
    let current = ACTIVE;
    let app: ReturnType<BillingApp['build']>;
    const interleaved = interleaveFirstTransaction(db, async () => {
      current = ENDED;
      const second = await app.request('/billing/callback/stub', {
        method: 'POST',
        body: '{"delivery":2}',
      });
      expect(second.status).toBe(200);
    });
    app = new BillingApp({
      getSqlClient: () => interleaved.db,
      clock: ports.clock,
      createId: ports.createId,
      log: createNoopLogger(),
      billing: createSubscriptionProviders({
        all: [subscriptionProvider(() => current)],
        checkout: 'stub',
      }),
      notifyUser: async () => {},
    }).build();
    const first = await app.request('/billing/callback/stub', {
      method: 'POST',
      body: '{"delivery":1}',
    });
    expect(first.status).toBe(200);
    expect(interleaved.fired()).toBe(true);
    expect(
      await db.query(
        sql<{
          status: string;
        }>`SELECT status FROM billing_subscriptions WHERE account_id = ${account}`
      )
    ).toEqual([{ status: 'ended' }]);
  } finally {
    await db.disconnect();
  }
});
