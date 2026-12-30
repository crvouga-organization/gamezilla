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
} from '@platform/payments-shared/subscription';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { applySubscriptionChange } from '@product/billing-server/apply-subscription-change';
import { registerSubscriptionRecheck } from '@product/billing-server/subscription-recheck-consumer';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { readAccess } from '@product/permissions-shared/read-access';
import fc from 'fast-check';
import { clientConfigFixture } from './client-config-fixture';

const ACCOUNT = '11111111-1111-4111-8111-111111111401';
const NOW = 1_800_000_000_000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const GRACE_MS = 7 * DAY_MS;

const subscription = (periodEndMs: number): SubscriptionChange => ({
  provider: 'stub',
  customerId: 'cus_ada',
  subscriptionId: 'sub_ada',
  offerPriceKey: 'subscription_monthly',
  subscription: { status: 'active', periodEndMs, endsAtPeriodEnd: false },
});

type ProviderAnswer = 'renewed' | 'unreachable' | 'unverifiable';

type ProviderState = { answer: ProviderAnswer; renewedEnd: number };

function unverifiableBilling(provider: ProviderState): SubscriptionBilling {
  return {
    provider: 'stub',
    startCheckout: () => Promise.reject(new Error('unused')),
    openPortal: () => Promise.reject(new Error('unused')),
    cancelSubscription: async () => {},
    refundPayment: async () => {},
    readCallback: async () => ({ kind: 'ignored' }),
    closeCheckouts: async () => null,
    readLiveSubscription: async () => null,
    readPayments: async () => [],
    readSubscription: async () => {
      if (provider.answer === 'unreachable') {
        throw new Error('the provider cannot be reached');
      }
      return provider.answer === 'renewed'
        ? subscription(provider.renewedEnd)
        : null;
    },
    readPaidCheckout: async () => null,
    listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
  };
}

async function openWorld(seed: number) {
  const db: SqlClient = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...AUTH_TABLES,
      ...BILLING_TABLES,
      ...OUTBOX_TABLES,
      clientConfigFixture,
    ])
  );
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await db.run(
    sql`INSERT INTO auth_external_accounts (id, user_id, provider, external_id) VALUES (${'billing:stub:cus_ada'}, ${ACCOUNT}, ${'billing:stub'}, ${'cus_ada'})`
  );
  const time = { now: NOW };
  const clock = { now: () => time.now };
  const provider: ProviderState = { answer: 'unreachable', renewedEnd: 0 };
  const billing = unverifiableBilling(provider);
  const registry = new OutboxConsumerRegistry();
  registerSubscriptionRecheck(
    registry,
    createSubscriptionProviders({ all: [billing], checkout: 'stub' })
  );
  await syncOutboxSubscriptions(db, { clock, registry });
  const ports = createHarnessAdapters({ seed });
  const drain = () =>
    drainOutbox({ db, clock, createId: ports.createId, registry });
  const access = async () =>
    (
      await readAccess(
        db,
        { actorId: ACCOUNT, accountId: ACCOUNT, isAnon: false },
        time.now
      )
    ).facts;
  const passUntil = async (endMs: number) => {
    const hours = Math.ceil((endMs - time.now) / HOUR_MS);
    for (let hour = 0; hour < hours; hour++) {
      time.now = Math.min(endMs, time.now + HOUR_MS);
      await drain();
    }
  };
  return { db, time, clock, provider, drain, access, passUntil };
}

async function storedSubscriptions(db: SqlClient): Promise<number> {
  const rows = await db.query(
    sql<{
      id: string;
    }>`SELECT id FROM billing_subscriptions WHERE account_id = ${ACCOUNT} AND deleted_at IS NULL`
  );
  return rows.length;
}

describe('a live subscription the payment provider cannot confirm', () => {
  test('stops subscription entitlement after grace, keeps the subscription, and gets it back on the next reading', async () => {
    // regression: billing-stale-subscription-grants-forever
    const world = await openWorld(21);
    try {
      const periodEnd = NOW + DAY_MS;
      await applySubscriptionChange({
        sql: world.db,
        clock: world.clock,
        accountId: ACCOUNT,
        readAtMs: world.clock.now(),
        change: subscription(periodEnd),
      });

      await world.passUntil(periodEnd + 6 * DAY_MS);
      expect((await world.access())['entitlement']).toBe('active');

      await world.passUntil(periodEnd + 8 * DAY_MS);
      const lapsed = await world.access();
      expect(lapsed['entitlement']).toBe('none');
      expect(lapsed['subscription']).toBe('live');
      expect(await storedSubscriptions(world.db)).toBe(1);

      world.provider.answer = 'renewed';
      world.provider.renewedEnd = periodEnd + 30 * DAY_MS;
      await world.passUntil(world.time.now + 2 * HOUR_MS);
      expect((await world.access())['entitlement']).toBe('active');
    } finally {
      await world.db.disconnect();
    }
  });
});

describe('a live subscription the payment provider cannot confirm', () => {
  test('a subscription stored before confirmations were recorded starts its grace at its first unverifiable reading', async () => {
    const world = await openWorld(22);
    try {
      const periodEnd = NOW + DAY_MS;
      await applySubscriptionChange({
        sql: world.db,
        clock: world.clock,
        accountId: ACCOUNT,
        readAtMs: world.clock.now(),
        change: subscription(periodEnd),
      });
      await world.db.run(
        sql`UPDATE billing_subscriptions SET confirmed_at = ${null}`
      );
      world.provider.answer = 'unverifiable';
      await world.passUntil(periodEnd + 2 * DAY_MS);
      expect((await world.access())['entitlement']).toBe('active');
      await world.passUntil(periodEnd + DAY_MS + GRACE_MS - HOUR_MS);
      expect((await world.access())['entitlement']).toBe('active');
      await world.passUntil(periodEnd + DAY_MS + GRACE_MS + 2 * HOUR_MS);
      expect((await world.access())['entitlement']).toBe('none');
    } finally {
      await world.db.disconnect();
    }
  });
});

describe('a live subscription the payment provider cannot confirm', () => {
  test('a provider outage within grace never stops subscription entitlement, and a longer one always does until it ends', async () => {
    await assertProperty(
      'a provider outage within grace never stops subscription entitlement, and a longer one always does until it ends',
      fc.asyncProperty(
        fc.constantFrom<ProviderAnswer>('unreachable', 'unverifiable'),
        fc.integer({ min: 0, max: 14 * DAY_MS }),
        fc.integer({ min: 1, max: 1_000 }),
        async (failure, outageMs, seed) => {
          const world = await openWorld(seed);
          try {
            const periodEnd = NOW + DAY_MS;
            await applySubscriptionChange({
              sql: world.db,
              clock: world.clock,
              accountId: ACCOUNT,
              readAtMs: world.clock.now(),
              change: subscription(periodEnd),
            });
            world.provider.answer = failure;
            await world.passUntil(periodEnd + outageMs);
            const during = await world.access();
            expect(during['entitlement']).toBe(
              outageMs <= GRACE_MS ? 'active' : 'none'
            );
            expect(during['subscription']).toBe('live');
            world.provider.answer = 'renewed';
            world.provider.renewedEnd = periodEnd + 30 * DAY_MS;
            world.time.now += DAY_MS;
            await world.drain();
            expect((await world.access())['entitlement']).toBe('active');
          } finally {
            await world.db.disconnect();
          }
        }
      ),
      { numRuns: 12 }
    );
  }, 60_000);
});
