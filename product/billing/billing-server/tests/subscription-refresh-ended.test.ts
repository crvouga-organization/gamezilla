import { afterEach, expect, test } from 'bun:test';
import type { SubscriptionChange } from '@platform/payments-shared/subscription';
import { applySubscriptionChange } from '@product/billing-server/apply-subscription-change';
import { refreshSubscription } from '@product/billing-shared/billing-operations';
import { engineScope, NOW_MS } from './billing-engine';
import {
  linkCustomer,
  stubProvider,
  subscriptionStatuses,
} from './stub-provider';

const TRIALING: SubscriptionChange = {
  provider: 'stub',
  customerId: 'cus_paid',
  subscriptionId: 'sub_paid',
  offerPriceKey: 'subscription_monthly',
  subscription: {
    status: 'trialing',
    periodEndMs: 1_900_000_000_000,
    endsAtPeriodEnd: false,
  },
};

const ENDED: SubscriptionChange = {
  ...TRIALING,
  subscription: { ...TRIALING.subscription, status: 'ended' },
};

const engines = engineScope();

afterEach(engines.closeAll);

async function open(current: () => SubscriptionChange) {
  const engine = await engines.open({
    adapters: [
      stubProvider({
        readSubscription: async () => current(),
        readLiveSubscription: async () => null,
      }),
    ],
  });
  await linkCustomer(engine.db, 'stub', 'cus_paid');
  await applySubscriptionChange({
    sql: engine.db,
    clock: { now: () => NOW_MS },
    accountId: 'acc_1',
    change: TRIALING,
    readAtMs: NOW_MS,
  });
  return engine;
}

test('a subscription the provider ended without telling anyone ends when the app asks', async () => {
  // regression: billing-refresh-keeps-ended-subscription
  const world = await open(() => ENDED);
  const result = await world.run(refreshSubscription, {});
  expect(result.outcome).toEqual({
    phase: 'succeeded',
    result: { confirmed: false },
  });
  expect(await subscriptionStatuses(world.db)).toEqual(['ended']);
  expect(world.notified).toEqual([
    'acc_1:billing:subscription:billing_subscriptions',
  ]);
});

test('a known subscription the provider cannot confirm is left as it was', async () => {
  const world = await open(() => {
    throw new Error('provider down');
  });
  const result = await world.run(refreshSubscription, {});
  expect(result.outcome).toMatchObject({
    phase: 'rejected',
    code: 'provider_unavailable',
  });
  expect(await subscriptionStatuses(world.db)).toEqual(['trialing']);
  expect(world.notified).toEqual([]);
});

test('refresh reads a newly listed subscription before recording its current status', async () => {
  const world = await engines.open({
    adapters: [
      stubProvider({
        listSubscriptions: async () => ({
          subscriptions: [
            {
              subscriptionId: TRIALING.subscriptionId,
              customerId: TRIALING.customerId,
              accountId: 'acc_1',
              subscription: TRIALING.subscription,
            },
          ],
          cursor: null,
        }),
        readSubscription: async (id) =>
          id === TRIALING.subscriptionId ? ENDED : null,
      }),
    ],
  });
  await linkCustomer(world.db, 'stub', TRIALING.customerId);
  const result = await world.run(refreshSubscription, {});
  expect(result.outcome).toEqual({
    phase: 'succeeded',
    result: { confirmed: false },
  });
  expect(await subscriptionStatuses(world.db)).toEqual(['ended']);
});
