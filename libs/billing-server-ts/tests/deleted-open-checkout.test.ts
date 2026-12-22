import { afterEach, expect, test } from 'bun:test';
import { registerBillingPrivacyConsumers } from '@libs/billing-server-ts/account-privacy-consumers';
import {
  BILLING_PRIVACY,
  closeAccountCheckouts,
  closeAccountMembership,
} from '@libs/billing-shared-ts/account-privacy';
import type {
  MembershipBilling,
  MembershipChange,
} from '@pkgs/billing-root-shared-ts/membership';
import { createMembershipProviders } from '@pkgs/billing-root-shared-ts/providers';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';
import { dbScope } from './billing-db';
import { linkCustomer, stubProvider } from './stub-provider';

const dbs = dbScope();
afterEach(dbs.closeAll);

const paidLate: MembershipChange = {
  provider: 'stub',
  customerId: 'cus_alice',
  subscriptionId: 'sub_late',
  offerPriceKey: 'subscription_monthly',
  membership: {
    status: 'active',
    periodEndMs: 1_900_000_000_000,
    endsAtPeriodEnd: false,
  },
};

async function deliver(
  db: SqlClient,
  billing: MembershipBilling | null,
  consumerId: string,
  type: string,
  ports: ReturnType<typeof createHarnessAdapters>
): Promise<number> {
  const registry = new OutboxConsumerRegistry();
  registerBillingPrivacyConsumers(
    registry,
    billing === null
      ? null
      : createMembershipProviders({ all: [billing], checkout: 'stub' })
  );
  const events = await db.query(
    sql<{
      payload: string;
    }>`SELECT payload FROM outbox_events WHERE type = ${type}`
  );
  for (const { payload } of events)
    await db.transaction((tx) =>
      Promise.resolve(
        registry
          .get(consumerId)
          ?.handler(
            { tx, clock: ports.clock, createId: ports.createId },
            JSON.parse(payload)
          )
      )
    );
  return events.length;
}

async function deleteAliceWithAnOpenCheckout(db: SqlClient) {
  const ports = createHarnessAdapters({ seed: 7 });
  const now = () => new Date(ports.clock.now());
  await linkCustomer(db, 'stub', 'cus_alice', 'alice');
  await db.transaction((tx) =>
    BILLING_PRIVACY.withdraw({
      tx,
      env: {
        actorId: 'alice',
        accountId: 'alice',
        deviceId: 'phone',
        isAnon: false,
        now,
        serverNow: now,
        createId: ports.createId,
      },
    })
  );
  return ports;
}

// regression: deleted-account-checkout-still-payable
test('deleting an account closes the checkout it left open', async () => {
  const db = await dbs.open();
  const ports = await deleteAliceWithAnOpenCheckout(db);
  const closed: string[] = [];
  const billing: MembershipBilling = {
    ...stubProvider(),
    closeCheckouts: async (customerId) => {
      closed.push(customerId);
      return null;
    },
  };
  const { type } = closeAccountCheckouts;
  const consumer = 'billing-close-deleted-checkouts';
  expect(await deliver(db, billing, consumer, type, ports)).toBe(1);
  expect(closed).toEqual(['cus_alice']);
  expect(await db.query(sql`SELECT id FROM billing_account_closures`)).toEqual(
    []
  );
});

// regression: deleted-account-checkout-still-payable
test('a checkout paid before it could be closed is canceled and refunded', async () => {
  const db = await dbs.open();
  const ports = await deleteAliceWithAnOpenCheckout(db);
  const canceled: string[] = [];
  const refunded: string[] = [];
  const billing: MembershipBilling = {
    ...stubProvider(),
    closeCheckouts: async () => paidLate,
    cancelMembership: async (id) => {
      canceled.push(id);
    },
    readPayments: async () => [
      {
        id: 'pay_late',
        paidAtMs: ports.clock.now() + 1,
        amountMinor: 700,
        currency: 'usd',
        refundedMinor: refunded.includes('pay_late') ? 700 : 0,
      },
    ],
    refundPayment: async (id) => {
      refunded.push(id);
    },
  };
  const { type } = closeAccountCheckouts;
  const consumer = 'billing-close-deleted-checkouts';
  await deliver(db, billing, consumer, type, ports);
  await deliver(db, billing, consumer, type, ports);
  expect(
    await deliver(
      db,
      billing,
      'billing-close-deleted-membership',
      closeAccountMembership.type,
      ports
    )
  ).toBe(1);
  expect({ canceled, refunded }).toEqual({
    canceled: ['sub_late'],
    refunded: ['pay_late'],
  });
  expect(
    await db.query(
      sql`SELECT account_id, subscription_id, cancellation_status FROM billing_account_closures`
    )
  ).toEqual([
    {
      account_id: 'alice',
      subscription_id: 'sub_late',
      cancellation_status: 'complete',
    },
  ]);
});

test('with no provider to close the checkout, the request stays pending', async () => {
  const db = await dbs.open();
  const ports = await deleteAliceWithAnOpenCheckout(db);
  const { type } = closeAccountCheckouts;
  const consumer = 'billing-close-deleted-checkouts';
  await expect(deliver(db, null, consumer, type, ports)).rejects.toThrow(
    'open checkouts can still be paid'
  );
});
