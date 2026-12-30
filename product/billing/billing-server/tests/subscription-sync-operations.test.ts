import { afterEach, describe, expect, test } from 'bun:test';
import type {
  PaidCheckout,
  SubscriptionBilling,
  SubscriptionChange,
} from '@platform/payments-shared/subscription';
import {
  confirmCheckoutReturn,
  refreshSubscription,
} from '@product/billing-shared/billing-operations';
import { engineScope } from './billing-engine';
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

const engines = engineScope();

afterEach(engines.closeAll);

function returning(paid: PaidCheckout | null, throws = false) {
  return stubProvider({
    readSubscription: async () => (paid === null ? null : paid.change),
    readPaidCheckout: async () => {
      if (throws) throw new Error('provider down');
      return paid;
    },
  });
}

async function confirm(provider: SubscriptionBilling) {
  const engine = await engines.open({ adapters: [provider] });
  const result = await engine.run(confirmCheckoutReturn, {
    sessionId: 'cs_paid',
  });
  return { result, db: engine.db };
}

describe('confirmCheckoutReturn', () => {
  test('a paid return projects the subscription before the webhook', async () => {
    // regression: billing-paid-return-waits-for-webhook
    const { result, db } = await confirm(
      returning({ accountId: 'acc_1', change: TRIALING })
    );
    expect(result.outcome).toEqual({
      phase: 'succeeded',
      result: { confirmed: true },
    });
    expect(await subscriptionStatuses(db)).toEqual(['trialing']);
  });

  test('an unpaid return leaves the account without a subscription', async () => {
    const { result, db } = await confirm(returning(null));
    expect(result.outcome).toEqual({
      phase: 'succeeded',
      result: { confirmed: false },
    });
    expect(await subscriptionStatuses(db)).toEqual([]);
  });

  test('a checkout that belongs to another account is refused', async () => {
    const { result, db } = await confirm(
      returning({ accountId: 'someone-else', change: TRIALING })
    );
    expect(result.outcome).toMatchObject({
      phase: 'rejected',
      code: 'customer_taken',
    });
    expect(await subscriptionStatuses(db)).toEqual([]);
  });

  test('a provider that cannot be reached leaves the subscription unwritten', async () => {
    const { result, db } = await confirm(returning(null, true));
    expect(result.outcome).toMatchObject({
      phase: 'rejected',
      code: 'provider_unavailable',
    });
    expect(await subscriptionStatuses(db)).toEqual([]);
  });
});

type Reading = SubscriptionChange | null | 'down';

async function refreshWith(reading: Reading, linked: boolean) {
  const asked: string[] = [];
  const engine = await engines.open({
    adapters: [
      stubProvider({
        readSubscription: async () => (reading === 'down' ? null : reading),
        readLiveSubscription: async (customerId) => {
          asked.push(customerId);
          if (reading === 'down') throw new Error('provider down');
          return reading;
        },
      }),
    ],
  });
  if (linked) await linkCustomer(engine.db, 'stub', 'cus_paid');
  return { engine, asked };
}

describe('refreshSubscription', () => {
  test('a subscription the provider never announced is found when the app asks', async () => {
    // regression: billing-subscribed-shows-free
    const { engine, asked } = await refreshWith(TRIALING, true);
    expect(await subscriptionStatuses(engine.db)).toEqual([]);
    const result = await engine.run(refreshSubscription, {});
    expect(result.outcome).toEqual({
      phase: 'succeeded',
      result: { confirmed: true },
    });
    expect(asked).toEqual(['cus_paid']);
    expect(await subscriptionStatuses(engine.db)).toEqual(['trialing']);
    expect(engine.notified).toEqual([
      'acc_1:billing:subscription:billing_subscriptions',
    ]);
  });

  test('asking again after the subscription is known changes nothing', async () => {
    const { engine } = await refreshWith(TRIALING, true);
    await engine.run(refreshSubscription, {});
    const again = await engine.run(refreshSubscription, {});
    expect(again.outcome).toEqual({
      phase: 'succeeded',
      result: { confirmed: true },
    });
    expect(await subscriptionStatuses(engine.db)).toEqual(['trialing']);
  });

  test('a person the provider has no live subscription for stays without one', async () => {
    const { engine } = await refreshWith(null, true);
    const result = await engine.run(refreshSubscription, {});
    expect(result.outcome).toEqual({
      phase: 'succeeded',
      result: { confirmed: false },
    });
    expect(await subscriptionStatuses(engine.db)).toEqual([]);
  });
});

test('Google Play confirms post-commit acknowledgement and allows resubscribing with a new purchase token', async () => {
  const acked: string[] = [];
  const google = (customerId: string, liveOld = false): SubscriptionBilling =>
    stubProvider({
      provider: 'google',
      readLiveSubscription: async (held) =>
        liveOld && held === 'tok_old'
          ? { ...TRIALING, provider: 'google', customerId: held }
          : null,
      readSubscription: async (sub) => ({
        ...TRIALING,
        provider: 'google',
        customerId: sub,
        subscriptionId: sub,
      }),
      readPaidCheckout: async (sessionId) => ({
        accountId: 'acc_1',
        change: {
          ...TRIALING,
          provider: 'google',
          customerId,
          subscriptionId: sessionId,
        },
      }),
      acknowledgePaidCheckout: async (sessionId) => {
        acked.push(sessionId);
      },
    });

  const takenEngine = await engines.open({
    adapters: [google('tok_new', true)],
  });
  await linkCustomer(takenEngine.db, 'google', 'tok_old');
  const blocked = await takenEngine.run(confirmCheckoutReturn, {
    sessionId: 'tok_new',
    provider: 'google',
  });
  expect(blocked.outcome).toMatchObject({
    phase: 'rejected',
    code: 'customer_taken',
  });
  expect(acked).toEqual([]);

  const resubEngine = await engines.open({
    adapters: [google('tok_new', false)],
  });
  await linkCustomer(resubEngine.db, 'google', 'tok_old');
  const ok = await resubEngine.run(confirmCheckoutReturn, {
    sessionId: 'tok_new',
    provider: 'google',
  });
  expect(ok.outcome).toEqual({
    phase: 'succeeded',
    result: { confirmed: true },
  });
  expect(acked).toEqual(['tok_new']);
});

describe('refreshSubscription, when the provider has nothing to confirm', () => {
  test('a person who never reached checkout costs the provider nothing', async () => {
    const { engine, asked } = await refreshWith(TRIALING, false);
    const result = await engine.run(refreshSubscription, {});
    expect(result.outcome).toEqual({
      phase: 'succeeded',
      result: { confirmed: false },
    });
    expect(asked).toEqual([]);
  });

  test('a provider that cannot be reached is reported so the app can ask again', async () => {
    const { engine } = await refreshWith('down', true);
    const result = await engine.run(refreshSubscription, {});
    expect(result.outcome).toMatchObject({
      phase: 'rejected',
      code: 'provider_unavailable',
    });
    expect(await subscriptionStatuses(engine.db)).toEqual([]);
  });

  test('a subscription that belongs to another customer is never taken', async () => {
    const { engine } = await refreshWith(
      { ...TRIALING, customerId: 'cus_someone_else' },
      true
    );
    const result = await engine.run(refreshSubscription, {});
    expect(result.outcome).toEqual({
      phase: 'succeeded',
      result: { confirmed: false },
    });
    expect(await subscriptionStatuses(engine.db)).toEqual([]);
  });
});

test('Google Play confirms post-commit acknowledgement and allows resubscribing with a new purchase token', async () => {
  const acked: string[] = [];
  const google = (customerId: string, liveOld = false): SubscriptionBilling =>
    stubProvider({
      provider: 'google',
      readLiveSubscription: async (held) =>
        liveOld && held === 'tok_old'
          ? { ...TRIALING, provider: 'google', customerId: held }
          : null,
      readSubscription: async (sub) => ({
        ...TRIALING,
        provider: 'google',
        customerId: sub,
        subscriptionId: sub,
      }),
      readPaidCheckout: async (sessionId) => ({
        accountId: 'acc_1',
        change: {
          ...TRIALING,
          provider: 'google',
          customerId,
          subscriptionId: sessionId,
        },
      }),
      acknowledgePaidCheckout: async (sessionId) => {
        acked.push(sessionId);
      },
    });

  const takenEngine = await engines.open({
    adapters: [google('tok_new', true)],
  });
  await linkCustomer(takenEngine.db, 'google', 'tok_old');
  const blocked = await takenEngine.run(confirmCheckoutReturn, {
    sessionId: 'tok_new',
    provider: 'google',
  });
  expect(blocked.outcome).toMatchObject({
    phase: 'rejected',
    code: 'customer_taken',
  });
  expect(acked).toEqual([]);

  const resubEngine = await engines.open({
    adapters: [google('tok_new', false)],
  });
  await linkCustomer(resubEngine.db, 'google', 'tok_old');
  const ok = await resubEngine.run(confirmCheckoutReturn, {
    sessionId: 'tok_new',
    provider: 'google',
  });
  expect(ok.outcome).toEqual({
    phase: 'succeeded',
    result: { confirmed: true },
  });
  expect(acked).toEqual(['tok_new']);
});
