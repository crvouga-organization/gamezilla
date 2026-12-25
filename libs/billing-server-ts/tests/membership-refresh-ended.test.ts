import { afterEach, expect, test } from 'bun:test';
import { applyMembershipChange } from '@libs/billing-server-ts/apply-membership-change';
import { refreshMembership } from '@libs/billing-shared-ts/billing-operations';
import type { SubscriptionChange } from '@pkgs/billing-root-shared-ts/subscription';
import { engineScope, NOW_MS } from './billing-engine';
import {
  linkCustomer,
  membershipStatuses,
  stubProvider,
} from './stub-provider';

const TRIALING: SubscriptionChange = {
  provider: 'stub',
  customerId: 'cus_paid',
  subscriptionId: 'sub_paid',
  offerPriceKey: 'subscription_monthly',
  membership: {
    status: 'trialing',
    periodEndMs: 1_900_000_000_000,
    endsAtPeriodEnd: false,
  },
};

const ENDED: SubscriptionChange = {
  ...TRIALING,
  membership: { ...TRIALING.membership, status: 'ended' },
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
  await applyMembershipChange({
    sql: engine.db,
    clock: { now: () => NOW_MS },
    accountId: 'acc_1',
    change: TRIALING,
    readAtMs: NOW_MS,
  });
  return engine;
}

test('a membership the provider ended without telling anyone ends when the app asks', async () => {
  // regression: billing-refresh-keeps-ended-membership
  const world = await open(() => ENDED);
  const result = await world.run(refreshMembership, {});
  expect(result.outcome).toEqual({
    phase: 'succeeded',
    result: { confirmed: false },
  });
  expect(await membershipStatuses(world.db)).toEqual(['ended']);
  expect(world.notified).toEqual([
    'acc_1:billing:membership:billing_subscriptions',
  ]);
});

test('a known membership the provider cannot confirm is left as it was', async () => {
  const world = await open(() => {
    throw new Error('provider down');
  });
  const result = await world.run(refreshMembership, {});
  expect(result.outcome).toMatchObject({
    phase: 'rejected',
    code: 'provider_unavailable',
  });
  expect(await membershipStatuses(world.db)).toEqual(['trialing']);
  expect(world.notified).toEqual([]);
});

test('refresh reads a newly listed membership before recording its current status', async () => {
  const world = await engines.open({
    adapters: [
      stubProvider({
        listSubscriptions: async () => ({
          subscriptions: [
            {
              subscriptionId: TRIALING.subscriptionId,
              customerId: TRIALING.customerId,
              accountId: 'acc_1',
              subscription: TRIALING.membership,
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
  const result = await world.run(refreshMembership, {});
  expect(result.outcome).toEqual({
    phase: 'succeeded',
    result: { confirmed: false },
  });
  expect(await membershipStatuses(world.db)).toEqual(['ended']);
});
