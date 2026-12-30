import { describe, expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  SubscriptionBilling,
  SubscriptionChange,
  SubscriptionPayment,
} from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { applySubscriptionChange } from '@product/billing-server/apply-subscription-change';
import { registerSubscriptionRecheck } from '@product/billing-server/subscription-recheck-consumer';
import { SUBSCRIPTION_RECHECK_AFTER_PERIOD_END_MS } from '@product/billing-shared/subscription-recheck';
import { BILLING_TABLES } from '@product/billing-shared/tables';

const ACCOUNT = '11111111-1111-4111-8111-111111111301';
const NOW = 1_800_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function change(
  periodEndMs: number,
  status: SubscriptionChange['subscription']['status'] = 'active'
): SubscriptionChange {
  return {
    provider: 'stub',
    customerId: 'cus_ada',
    subscriptionId: 'sub_ada',
    offerPriceKey: 'subscription_monthly',
    subscription: { status, periodEndMs, endsAtPeriodEnd: false },
  };
}

function stubProvider(
  current: () => SubscriptionChange | null,
  payments: readonly SubscriptionPayment[] = []
) {
  const reads: string[] = [];
  const provider: SubscriptionBilling = {
    provider: 'stub',
    startCheckout: () => Promise.reject(new Error('unused')),
    openPortal: () => Promise.reject(new Error('unused')),
    cancelSubscription: async () => {},
    refundPayment: async () => {},
    readCallback: async () => ({ kind: 'ignored' }),
    closeCheckouts: async () => null,
    readLiveSubscription: async () => null,
    readPayments: async () => payments,
    readSubscription: async (id) => {
      reads.push(id);
      return current();
    },
    listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
    readPaidCheckout: async () => null,
  };
  return { provider, reads };
}

async function openWorld() {
  const db: SqlClient = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...AUTH_TABLES, ...BILLING_TABLES, ...OUTBOX_TABLES])
  );
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await db.run(
    sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id) VALUES (${'billing:stub:cus_ada'}, ${ACCOUNT}, ${'billing:stub'}, ${'cus_ada'})`
  );
  const time = { now: NOW };
  const clock = { now: () => time.now };
  return { db, time, clock };
}

async function storedPeriodEnd(db: SqlClient): Promise<string | null> {
  const rows = await db.query(
    sql<{
      current_period_end: string | null;
    }>`SELECT current_period_end FROM billing_subscriptions WHERE account_id = ${ACCOUNT}`
  );
  return rows[0]?.current_period_end ?? null;
}

describe('a subscription whose renewal news never arrived', () => {
  test('is brought up to date by its re-check after the period end', async () => {
    // regression: billing-subscription-never-reconciled
    const { db, time, clock } = await openWorld();
    try {
      const firstEnd = NOW + DAY_MS;
      const renewedEnd = firstEnd + 30 * DAY_MS;
      const { provider, reads } = stubProvider(() => change(renewedEnd));
      const registry = new OutboxConsumerRegistry();
      registerSubscriptionRecheck(
        registry,
        createSubscriptionProviders({ all: [provider], checkout: 'stub' })
      );
      await syncOutboxSubscriptions(db, { clock, registry });
      await applySubscriptionChange({
        sql: db,
        clock,
        readAtMs: clock.now(),
        accountId: ACCOUNT,
        change: change(firstEnd),
      });
      const ports = createHarnessAdapters({ seed: 11 });
      const drain = () =>
        drainOutbox({ db, clock, createId: ports.createId, registry });

      time.now = firstEnd + SUBSCRIPTION_RECHECK_AFTER_PERIOD_END_MS - 1;
      await drain();
      expect(reads).toEqual([]);

      time.now = firstEnd + SUBSCRIPTION_RECHECK_AFTER_PERIOD_END_MS;
      const result = await drain();
      expect(reads).toEqual(['sub_ada']);
      expect(result.notifyUserIds).toEqual([ACCOUNT]);
      expect(await storedPeriodEnd(db)).toBe(
        new Date(renewedEnd).toISOString()
      );

      await drain();
      expect(reads).toEqual(['sub_ada']);
    } finally {
      await db.disconnect();
    }
  });
});

describe('a subscription whose renewal news never arrived', () => {
  test('an ended subscription is never asked about again', async () => {
    const { db, time, clock } = await openWorld();
    try {
      await applySubscriptionChange({
        sql: db,
        clock,
        readAtMs: clock.now(),
        accountId: ACCOUNT,
        change: change(NOW + DAY_MS, 'ended'),
      });
      const { provider, reads } = stubProvider(() => change(NOW, 'ended'));
      const registry = new OutboxConsumerRegistry();
      registerSubscriptionRecheck(
        registry,
        createSubscriptionProviders({ all: [provider], checkout: 'stub' })
      );
      const ports = createHarnessAdapters({ seed: 12 });
      time.now = NOW + 365 * DAY_MS;
      await drainOutbox({ db, clock, createId: ports.createId, registry });
      expect(reads).toEqual([]);
    } finally {
      await db.disconnect();
    }
  });
});

async function recheckWorld(
  current: () => SubscriptionChange | null,
  payments: readonly SubscriptionPayment[] = []
) {
  const world = await openWorld();
  const { provider, reads } = stubProvider(current, payments);
  const registry = new OutboxConsumerRegistry();
  registerSubscriptionRecheck(
    registry,
    createSubscriptionProviders({ all: [provider], checkout: 'stub' })
  );
  await syncOutboxSubscriptions(world.db, { clock: world.clock, registry });
  const ports = createHarnessAdapters({ seed: 13 });
  const drain = () =>
    drainOutbox({
      db: world.db,
      clock: world.clock,
      createId: ports.createId,
      registry,
    });
  return { ...world, reads, drain };
}

describe('a subscription the provider cannot confirm', () => {
  test('keeps its standing and is asked about again the next day', async () => {
    // regression: billing-recheck-ends-on-unverifiable-reading
    const periodEnd = NOW + DAY_MS;
    const { db, time, clock, reads, drain } = await recheckWorld(() => null);
    try {
      await applySubscriptionChange({
        sql: db,
        clock,
        readAtMs: clock.now(),
        accountId: ACCOUNT,
        change: change(periodEnd),
      });
      time.now = periodEnd + SUBSCRIPTION_RECHECK_AFTER_PERIOD_END_MS;
      await drain();
      expect(reads).toEqual(['sub_ada']);
      expect(await storedPeriodEnd(db)).toBe(new Date(periodEnd).toISOString());

      time.now += DAY_MS;
      await drain();
      expect(reads).toEqual(['sub_ada', 'sub_ada']);
    } finally {
      await db.disconnect();
    }
  });
});

describe('a subscription whose provider is not configured when its re-check runs', () => {
  test('keeps its re-check chain and is read once the provider is back', async () => {
    // regression: billing-recheck-chain-ends-without-provider
    const periodEnd = NOW + DAY_MS;
    const { db, time, clock } = await openWorld();
    try {
      const ports = createHarnessAdapters({ seed: 14 });
      const withoutProvider = new OutboxConsumerRegistry();
      registerSubscriptionRecheck(withoutProvider, null);
      await syncOutboxSubscriptions(db, { clock, registry: withoutProvider });
      await applySubscriptionChange({
        sql: db,
        clock,
        readAtMs: clock.now(),
        accountId: ACCOUNT,
        change: change(periodEnd),
      });
      time.now = periodEnd + SUBSCRIPTION_RECHECK_AFTER_PERIOD_END_MS;
      await drainOutbox({
        db,
        clock,
        createId: ports.createId,
        registry: withoutProvider,
      });

      const renewedEnd = periodEnd + 30 * DAY_MS;
      const { provider, reads } = stubProvider(() => change(renewedEnd));
      const restored = new OutboxConsumerRegistry();
      registerSubscriptionRecheck(
        restored,
        createSubscriptionProviders({ all: [provider], checkout: 'stub' })
      );
      time.now += DAY_MS;
      await drainOutbox({
        db,
        clock,
        createId: ports.createId,
        registry: restored,
      });

      expect(reads).toEqual(['sub_ada']);
      expect(await storedPeriodEnd(db)).toBe(
        new Date(renewedEnd).toISOString()
      );
    } finally {
      await db.disconnect();
    }
  });
});

describe('a payment whose news never arrived', () => {
  test('is kept as evidence by the re-check that reads the renewal', async () => {
    // regression: billing-payment-evidence-only-from-callbacks
    const firstEnd = NOW + DAY_MS;
    const renewal: SubscriptionPayment = {
      id: 'pay_renewal',
      paidAtMs: firstEnd,
      amountMinor: 500,
      currency: 'usd',
      refundedMinor: 0,
    };
    const { db, time, clock, drain } = await recheckWorld(
      () => change(firstEnd + 30 * DAY_MS),
      [renewal]
    );
    try {
      await applySubscriptionChange({
        sql: db,
        clock,
        readAtMs: clock.now(),
        accountId: ACCOUNT,
        change: change(firstEnd),
      });
      time.now = firstEnd + SUBSCRIPTION_RECHECK_AFTER_PERIOD_END_MS;
      await drain();
      expect(
        await db.query(
          sql<{
            payment_id: string;
            account_id: string;
          }>`SELECT payment_id, account_id FROM billing_payment_evidence`
        )
      ).toEqual([{ payment_id: 'pay_renewal', account_id: ACCOUNT }]);
    } finally {
      await db.disconnect();
    }
  });
});
