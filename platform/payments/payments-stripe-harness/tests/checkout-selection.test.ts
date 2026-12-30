import { expect, test } from 'bun:test';
import { CONTRACT_OFFER } from '@platform/payments-shared/contract-fixtures';
import { StripeTestMode } from '@platform/payments-stripe-harness/stripe-test-mode';
import { createStripeSubscriptionBilling } from '@platform/payments-stripe-server/stripe-subscription';

const MONTHLY = 'subscription_monthly';
const YEARLY = 'subscription_yearly';

async function shop() {
  const stripe = new StripeTestMode({ nowMs: 1_800_000_000_000 });
  await stripe.seedPrices([MONTHLY, YEARLY]);
  const customerId = (await stripe.stripe.customers.create({})).id;
  const billing = createStripeSubscriptionBilling({
    secretKey: stripe.secretKey,
    webhookSecret: stripe.webhookSecret,
    offer: CONTRACT_OFFER,
    now: () => stripe.now(),
    transport: { origin: stripe.origin, fetch: stripe.fetch },
  });
  const pick = async (picked: {
    readonly priceKey: string;
    readonly trialEligible?: boolean;
  }) => {
    const started = await billing.startCheckout({
      accountId: 'alice',
      customerId,
      email: 'alice@example.test',
      returnUrl: 'https://app.test/settings/billing',
      ...picked,
    });
    if (started.kind !== 'checkout') throw new Error(started.kind);
    return started.url;
  };
  const payable = async () => {
    const open = await stripe.stripe.checkout.sessions.list({ status: 'open' });
    return await Promise.all(
      open.data.map(async ({ id, url }) => {
        const items = await stripe.stripe.checkout.sessions.listLineItems(id);
        return { url, catalogPriceId: items.data[0]?.price?.lookup_key };
      })
    );
  };
  return { pick, payable };
}

// regression: checkout-reopens-other-price
test('picking another price after leaving checkout opens a checkout for that price and closes the old one', async () => {
  const { pick, payable } = await shop();
  for (const priceKey of [YEARLY, MONTHLY, YEARLY]) {
    const url = await pick({ priceKey });
    expect(await payable()).toEqual([
      { url, catalogPriceId: CONTRACT_OFFER.prices[priceKey]?.catalogPriceId },
    ]);
  }
});

test('picking the same price again continues the same checkout', async () => {
  const { pick, payable } = await shop();
  const url = await pick({ priceKey: MONTHLY });
  expect(await pick({ priceKey: MONTHLY })).toBe(url);
  expect(await payable()).toHaveLength(1);
});

test('a checkout opened with a trial is not reused once the trial is spent', async () => {
  const { pick, payable } = await shop();
  const withTrial = await pick({ priceKey: MONTHLY, trialEligible: true });
  const without = await pick({ priceKey: MONTHLY, trialEligible: false });
  expect(without).not.toBe(withTrial);
  expect(await payable()).toHaveLength(1);
});
