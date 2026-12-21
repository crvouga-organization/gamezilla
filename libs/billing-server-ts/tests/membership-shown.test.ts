import { describe, expect, test } from 'bun:test';
import { AUTH_TABLES } from '@libs/auth-shared-ts/tables';
import { applyMembershipChange } from '@libs/billing-server-ts/apply-membership-change';
import { registerMembershipRecheck } from '@libs/billing-server-ts/membership-recheck-consumer';
import { registerMembershipShown } from '@libs/billing-server-ts/membership-shown';
import { createBillingServer } from '@libs/billing-server-ts/sub-server';
import { MEMBERSHIP_RECHECK_AFTER_PERIOD_END_MS } from '@libs/billing-shared-ts/membership-recheck';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import type { MembershipChange } from '@pkgs/billing-root-shared-ts/membership';
import { createMembershipProviders } from '@pkgs/billing-root-shared-ts/providers';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { createServiceRecorder } from '@pkgs/observability-root-shared-ts/experience-metrics';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { syncOutboxSubscriptions } from '@pkgs/outbox-shared-ts/subscriptions';
import { OUTBOX_TABLES } from '@pkgs/outbox-shared-ts/tables';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import { linkCustomer, stubProvider } from './stub-provider';

const NOW = 1_800_000_000_000;
const MINUTE_MS = 60_000;
const MONTH_MS = 30 * 24 * 60 * MINUTE_MS;

function change(overrides: Partial<MembershipChange> = {}): MembershipChange {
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

async function openWorld(current: () => MembershipChange | null) {
  const db: SqlClient = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...AUTH_TABLES, ...BILLING_TABLES, ...OUTBOX_TABLES])
  );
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
  const provider = stubProvider({
    readMembership: () =>
      new Promise((resolve) => {
        resolve(current());
      }),
  });
  registerMembershipRecheck(
    registry,
    createMembershipProviders({ all: [provider], checkout: 'stub' })
  );
  await syncOutboxSubscriptions(db, { clock, registry });
  let ids = 0;
  const drain = () =>
    drainOutbox({ db, clock, createId: () => `id-${++ids}`, registry });
  const show = (shown: MembershipChange) =>
    applyMembershipChange({
      sql: db,
      clock,
      accountId: 'acc_1',
      change: shown,
      readAtMs: time.now,
    });
  return { db, time, counted, drain, show };
}

// regression: billing-membership-changes-never-measured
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
