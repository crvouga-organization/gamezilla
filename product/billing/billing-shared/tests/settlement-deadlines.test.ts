import { expect, test } from 'bun:test';
import {
  checkoutSettlementDue,
  recordPendingCheckout,
} from '@libs/billing-shared-ts/checkout-settlement';
import { membershipDiscoveryBackoffMs } from '@libs/billing-shared-ts/membership-discovery';
import {
  membershipRecheckDue,
  scheduleMembershipRecheck,
} from '@libs/billing-shared-ts/membership-recheck';
import {
  accessAfterPayment,
  paymentAccessDue,
  schedulePaymentAccessCheck,
} from '@libs/billing-shared-ts/payment-access';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { CASE_NOW_MS } from '@libs/permissions-shared-ts/people';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import type { SubscriptionChange } from '@pkgs/billing-root-shared-ts/subscription';
import { OUTBOX_TABLES } from '@pkgs/outbox-shared-ts/tables';
import sql from '@pkgs/sql-root-shared-ts/sql';

const hour = 3_600_000;
const now = CASE_NOW_MS;
const checkout = {
  provider: 'stripe',
  customerId: 'cus',
  accountId: 'owner',
  startedAtMs: now,
};

async function fixture() {
  const db = await openConformanceDb([...BILLING_TABLES, ...OUTBOX_TABLES]);
  async function events(type: string) {
    const rows = await db.query(sql<{ available_at: string; payload: string }>`
      SELECT available_at,payload FROM outbox_events WHERE type=${type} ORDER BY available_at,id`);
    return rows.map((row) => {
      const payload: unknown = JSON.parse(row.payload);
      return { at: Date.parse(row.available_at), payload };
    });
  }
  async function grant(
    accountId: string,
    status: string,
    delay: number,
    deleted = false
  ) {
    const at = new Date(now + delay).toISOString();
    const id = accountId + status;
    await db.run(sql`INSERT INTO billing_subscriptions
      (id,account_id,provider,provider_subscription_id,status,created_at,updated_at,deleted_at)
      VALUES (${id},${accountId},${checkout.provider},${id},${status},${at},${at},${deleted ? at : null})`);
  }
  return { db, events, grant, [Symbol.asyncDispose]: () => db.disconnect() };
}

test('a delayed retry cannot postpone either settlement deadline', async () => {
  await using f = await fixture();
  for (const stage of ['grace', 'final'] as const) {
    await recordPendingCheckout(f.db, checkout, { stage, nowMs: now });
    await recordPendingCheckout(f.db, checkout, {
      stage,
      nowMs: now + hour * 2,
    });
  }
  expect(await f.events(checkoutSettlementDue.type)).toEqual([
    { at: now + hour, payload: checkout },
    { at: now + 25 * hour, payload: checkout },
  ]);
});

test('membership rechecks honor the period end, apply a minimum delay and stop on termination', async () => {
  await using f = await fixture();
  const change: SubscriptionChange = {
    ...checkout,
    subscriptionId: 'renew',
    offerPriceKey: null,
    membership: {
      status: 'active',
      periodEndMs: now + hour,
      endsAtPeriodEnd: false,
    },
  };
  await scheduleMembershipRecheck(f.db, change, now);
  await scheduleMembershipRecheck(f.db, change, now);
  for (const [subscriptionId, status, periodEndMs] of [
    ['trial', 'trialing', null],
    ['past', 'delinquent', now - hour],
    ['ended', 'ended', now + hour],
  ] as const) {
    await scheduleMembershipRecheck(
      f.db,
      {
        ...change,
        subscriptionId,
        membership: { ...change.membership, status, periodEndMs },
      },
      now
    );
  }
  expect(await f.events(membershipRecheckDue.type)).toEqual([
    {
      at: now + 24 * hour,
      payload: { provider: 'stripe', subscriptionId: 'past' },
    },
    {
      at: now + 24 * hour,
      payload: { provider: 'stripe', subscriptionId: 'trial' },
    },
    {
      at: now + 25 * hour,
      payload: { provider: 'stripe', subscriptionId: 'renew' },
    },
  ]);
});

test('discovery backoff rises to ten minutes and stays bounded', () => {
  expect([0, 1, 2, 3, 4, 5, 100].map(membershipDiscoveryBackoffMs)).toEqual([
    60000, 60000, 120000, 300000, 600000, 600000, 600000,
  ]);
});

test('a payment waits for access on its own account and reports the earliest qualifying write', async () => {
  await using f = await fixture();
  await f.grant('other', 'active', 0);
  await f.grant('owner', 'active', 0, true);
  await f.grant('owner', 'incomplete', 0);
  const input = { ...checkout, paidAtMs: now, nowMs: now + 500 };
  await schedulePaymentAccessCheck(f.db, input);
  const pending = { accountId: 'owner', paidAtMs: now, accessAtMs: null };
  expect(await f.events(paymentAccessDue.type)).toEqual([
    { at: now + 30000, payload: pending },
  ]);
  expect(await accessAfterPayment(f.db, pending)).toBe(false);
  await f.grant('owner', 'trialing', 1300);
  await f.db.run(
    sql`UPDATE billing_subscriptions SET deleted_at=${null},updated_at=${new Date(now + 3400).toISOString()} WHERE id=${'owneractive'}`
  );
  await schedulePaymentAccessCheck(f.db, { ...input, nowMs: now + 3500 });
  expect(await f.events(paymentAccessDue.type)).toEqual([
    { at: now + 30000, payload: pending },
  ]);
  expect(await accessAfterPayment(f.db, pending)).toBe(1300);
});

test('observed access survives a later cancellation and clock skew never records negative latency', async () => {
  await using f = await fixture();
  await f.grant('owner', 'active', -2000);
  await schedulePaymentAccessCheck(f.db, {
    ...checkout,
    paidAtMs: now,
    nowMs: now + 400,
  });
  const seen = { accountId: 'owner', paidAtMs: now, accessAtMs: now + 400 };
  expect(await f.events(paymentAccessDue.type)).toEqual([
    { at: now + 400, payload: seen },
  ]);
  await f.db.run(
    sql`UPDATE billing_subscriptions SET status=${'ended'} WHERE account_id=${'owner'}`
  );
  expect(await accessAfterPayment(f.db, seen)).toBe(400);
  expect(await accessAfterPayment(f.db, { ...seen, accessAtMs: now - 1 })).toBe(
    0
  );
});
