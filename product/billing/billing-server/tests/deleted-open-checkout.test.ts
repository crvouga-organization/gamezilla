import { afterEach, expect, test } from 'bun:test';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  SubscriptionBilling,
  SubscriptionChange,
} from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { registerBillingPrivacyConsumers } from '@product/billing-server/account-privacy-consumers';
import {
  BILLING_PRIVACY,
  closeAccountCheckouts,
  closeAccountSubscription,
} from '@product/billing-shared/account-privacy';
import { SUBSCRIPTION_DELIVERY } from '@product/billing-shared/durable-billing-ids';
import { dbScope } from './billing-db';
import { linkCustomer, stubProvider } from './stub-provider';

const dbs = dbScope();
afterEach(dbs.closeAll);

const paidLate: SubscriptionChange = {
  provider: 'stub',
  customerId: 'cus_alice',
  subscriptionId: 'sub_late',
  offerPriceKey: 'subscription_monthly',
  subscription: {
    status: 'active',
    periodEndMs: 1_900_000_000_000,
    endsAtPeriodEnd: false,
  },
};

type Deletion = {
  readonly db: SqlClient;
  readonly ports: ReturnType<typeof createHarnessAdapters>;
};

const CLOSE_CHECKOUTS = {
  consumer: 'billing-close-deleted-checkouts',
  type: closeAccountCheckouts.type,
};
const CLOSE_SUBSCRIPTION = {
  consumer: SUBSCRIPTION_DELIVERY.close,
  type: closeAccountSubscription.type,
};

async function deliver(
  { db, ports }: Deletion,
  billing: SubscriptionBilling | null,
  to: { readonly consumer: string; readonly type: string }
): Promise<number> {
  const registry = new OutboxConsumerRegistry();
  registerBillingPrivacyConsumers(
    registry,
    billing === null
      ? null
      : createSubscriptionProviders({ all: [billing], checkout: 'stub' })
  );
  const events = await db.query(
    sql<{
      payload: string;
    }>`SELECT payload FROM outbox_events WHERE type = ${to.type}`
  );
  for (const { payload } of events)
    await db.transaction((tx) =>
      Promise.resolve(
        registry
          .get(to.consumer)
          ?.handler(
            { tx, clock: ports.clock, createId: ports.createId },
            JSON.parse(payload)
          )
      )
    );
  return events.length;
}

async function deleteAliceWithAnOpenCheckout(): Promise<Deletion> {
  const db = await dbs.open();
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
  return { db, ports };
}

// regression: deleted-account-checkout-still-payable
test('deleting an account closes the checkout it left open', async () => {
  const deletion = await deleteAliceWithAnOpenCheckout();
  const closed: string[] = [];
  const billing: SubscriptionBilling = {
    ...stubProvider(),
    closeCheckouts: async (customerId) => {
      closed.push(customerId);
      return null;
    },
  };
  expect(await deliver(deletion, billing, CLOSE_CHECKOUTS)).toBe(1);
  expect(closed).toEqual(['cus_alice']);
  expect(
    await deletion.db.query(
      sql<{ id: string }>`SELECT id FROM billing_account_closures`
    )
  ).toEqual([]);
});

// regression: deleted-account-checkout-still-payable
test('a checkout paid before it could be closed is canceled and refunded', async () => {
  const deletion = await deleteAliceWithAnOpenCheckout();
  const canceled: string[] = [];
  const refunded: string[] = [];
  const billing: SubscriptionBilling = {
    ...stubProvider(),
    closeCheckouts: async () => paidLate,
    cancelSubscription: async (id) => {
      canceled.push(id);
    },
    readPayments: async () => [
      {
        id: 'pay_late',
        paidAtMs: deletion.ports.clock.now() + 1,
        amountMinor: 700,
        currency: 'usd',
        refundedMinor: refunded.includes('pay_late') ? 700 : 0,
      },
    ],
    refundPayment: async (id) => {
      refunded.push(id);
    },
  };
  await deliver(deletion, billing, CLOSE_CHECKOUTS);
  await deliver(deletion, billing, CLOSE_CHECKOUTS);
  expect(await deliver(deletion, billing, CLOSE_SUBSCRIPTION)).toBe(1);
  expect({ canceled, refunded }).toEqual({
    canceled: ['sub_late'],
    refunded: ['pay_late'],
  });
  expect(
    await deletion.db.query(
      sql<
        Record<string, unknown>
      >`SELECT account_id, subscription_id, cancellation_status FROM billing_account_closures`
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
  const deletion = await deleteAliceWithAnOpenCheckout();
  await expect(deliver(deletion, null, CLOSE_CHECKOUTS)).rejects.toThrow(
    'open checkouts can still be paid'
  );
});
