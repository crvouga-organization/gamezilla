import { describe, expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createServiceRecorder } from '@platform/observability-shared/experience-metrics';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type { SubscriptionChange } from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { applyMembershipChange } from '@product/billing-server/apply-membership-change';
import { registerMembershipRecheck } from '@product/billing-server/membership-recheck-consumer';
import { registerMembershipShown } from '@product/billing-server/membership-shown';
import { createBillingServer } from '@product/billing-server/sub-server';
import { MEMBERSHIP_RECHECK_AFTER_PERIOD_END_MS } from '@product/billing-shared/membership-recheck';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { linkCustomer, stubProvider } from './stub-provider';

const NOW = 1_800_000_000_000;
const MINUTE_MS = 60_000;
const MONTH_MS = 30 * 24 * 60 * MINUTE_MS;

function change(
  overrides: Partial<SubscriptionChange> = {}
): SubscriptionChange {
  return {
    provider: 'stub',
    customerId: 'cus_ada',
    subscriptionId: 'sub_ada',
    offerPriceKey: 'subscription_monthly',
    membership: {
      status: 'active',
      periodEndMs: NOW + MONTH_MS,
      endsAtPeriodEnd: false,
    },
    changedAtMs: NOW - MINUTE_MS,
    ...overrides,
  };
}

async function openWorld(current: () => SubscriptionChange | null) {
  const db: SqlClient = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...AUTH_TABLES, ...BILLING_TABLES, ...OUTBOX_TABLES])
  );
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await linkCustomer(db, 'stub', 'cus_ada');
  const time = { now: NOW };
  const clock = { now: () => time.now };
  const counted: string[] = [];
  const registry = new OutboxConsumerRegistry();
  registerMembershipShown(registry, () =>
    createServiceRecorder((_value, dimensions) => {
      counted.push(
        `${dimensions['app.service.target']}:${dimensions['app.outcome']}`
      );
      return true;
    })
  );
  const provider = stubProvider({ readSubscription: async () => current() });
  registerMembershipRecheck(
    registry,
    createSubscriptionProviders({ all: [provider], checkout: 'stub' })
  );
  await syncOutboxSubscriptions(db, { clock, registry });
  let ids = 0;
  const drain = () =>
    drainOutbox({ db, clock, createId: () => `id-${++ids}`, registry });
  const show = (shown: SubscriptionChange) =>
    applyMembershipChange({
      sql: db,
      clock,
      accountId: 'acc_1',
      change: shown,
      readAtMs: time.now,
    });
  return { db, time, counted, drain, show };
}

// regression: billing-subscription-changes-never-measured
describe('membership changes shown within fifteen minutes', () => {
  test('a change shown soon after the payment company made it is good', async () => {
    const world = await openWorld(() => null);
    await world.show(change());
    await world.drain();
    expect(world.counted).toEqual(['membership-reflected:good']);
    await world.db.disconnect();
  });

  test('a change shown more than fifteen minutes later is bad', async () => {
    const world = await openWorld(() => null);
    await world.show(change({ changedAtMs: NOW - 16 * MINUTE_MS }));
    await world.drain();
    expect(world.counted).toEqual(['membership-reflected:bad']);
    await world.db.disconnect();
  });

  test('a change the payment company gave no time for cannot count as good', async () => {
    const world = await openWorld(() => null);
    const { changedAtMs: _unreported, ...undated } = change();
    await world.show(undated);
    await world.drain();
    expect(world.counted).toEqual(['membership-reflected:unknown']);
    await world.db.disconnect();
  });

  test('reading a membership that already shows counts nothing', async () => {
    const world = await openWorld(() => null);
    await world.show(change());
    world.time.now += 20 * MINUTE_MS;
    await world.show(change());
    await world.drain();
    expect(world.counted).toEqual(['membership-reflected:good']);
    await world.db.disconnect();
  });

  test('a renewal found only by a late recheck is counted as bad', async () => {
    const renewedAtMs = NOW + MONTH_MS;
    const renewed = change({
      membership: {
        status: 'active',
        periodEndMs: NOW + 2 * MONTH_MS,
        endsAtPeriodEnd: false,
      },
      changedAtMs: renewedAtMs,
    });
    const world = await openWorld(() => renewed);
    await world.show(change());
    await world.drain();
    world.time.now = renewedAtMs + MEMBERSHIP_RECHECK_AFTER_PERIOD_END_MS;
    await world.drain();
    await world.drain();
    expect(world.counted).toEqual([
      'membership-reflected:good',
      'membership-reflected:bad',
    ]);
    await world.db.disconnect();
  });

  test('the billing server counts them', () => {
    const registry = new OutboxConsumerRegistry();
    createBillingServer(null).registerOutbox?.(registry);
    expect(registry.get('billing-membership-shown')).toBeDefined();
  });
});
