import { expect, test } from 'bun:test';
import { AUTH_TABLES } from '@libs/auth-shared-ts/tables';
import { BillingApp } from '@libs/billing-server-ts/billing-app';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { createSubscriptionProviders } from '@pkgs/billing-root-shared-ts/providers';
import type {
  Subscription,
  SubscriptionBilling,
} from '@pkgs/billing-root-shared-ts/subscription';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { OUTBOX_TABLES } from '@pkgs/outbox-shared-ts/tables';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { syncEngineExternalEvents } from '@pkgs/sync-engine-shared-ts/tables';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';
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

function membershipProvider(read: () => Subscription): SubscriptionBilling {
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
      membership: read(),
    }),
    listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
    readPaidCheckout: async () => null,
    readCallback: async () => ({
      kind: 'membership',
      provider: 'stub',
      customerId: 'cus_alice',
      subscriptionId: 'sub_alice',
      offerPriceKey: null,
      membership: read(),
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
        all: [membershipProvider(() => current)],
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
