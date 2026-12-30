// regression: refund-kept-grace
import { describe, expect, test } from 'bun:test';
import { CONTRACT_OFFER } from '@platform/payments-shared/contract-fixtures';
import type { CallbackResult } from '@platform/payments-shared/subscription';
import { StripeTestMode } from '@platform/payments-stripe-harness/stripe-test-mode';
import { createStripeSubscriptionBilling } from '@platform/payments-stripe-server/stripe-subscription';

const NOW_MS = 1_800_000_000_000;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

async function paidMember() {
  const stripe = new StripeTestMode({ nowMs: NOW_MS });
  await stripe.seedPrices(
    Object.values(CONTRACT_OFFER.prices).map((spec) => spec.catalogPriceId)
  );
  const customer = await stripe.stripe.customers.create({
    email: 'ada@people.test',
  });
  const card = await stripe.stripe.paymentMethods.attach('pm_card_visa', {
    customer: customer.id,
  });
  const [price] = (
    await stripe.stripe.prices.list({ lookup_keys: ['subscription_monthly'] })
  ).data;
  if (price === undefined) throw new Error('no monthly price');
  const subscription = await stripe.stripe.subscriptions.create({
    customer: customer.id,
    items: [{ price: price.id }],
    default_payment_method: card.id,
  });
  stripe.advance(10 * DAY_MS);
  const billing = createStripeSubscriptionBilling({
    secretKey: stripe.secretKey,
    webhookSecret: stripe.webhookSecret,
    offer: CONTRACT_OFFER,
    now: () => stripe.now(),
    transport: { origin: stripe.origin, fetch: stripe.fetch },
  });
  const read = async (type: string, id: string): Promise<CallbackResult> =>
    await billing.readCallback(
      await stripe.signed({
        rawBody: stripe.lastSent(type, id).body,
        timestampS: Math.floor(stripe.now() / 1000),
      })
    );
  const refund = async (amount?: number): Promise<string> => {
    const intent = (
      await stripe.stripe.paymentIntents.list({ customer: customer.id })
    ).data.find(({ status }) => status === 'succeeded');
    if (intent === undefined) throw new Error('no payment');
    const refunded = await stripe.stripe.refunds.create({
      payment_intent: intent.id,
      ...(amount === undefined ? {} : { amount }),
    });
    if (typeof refunded.charge !== 'string') throw new Error('no charge');
    return refunded.charge;
  };
  return { stripe, customer, subscription, read, refund };
}

async function periodEnds(
  { stripe, customer, subscription }: Awaited<ReturnType<typeof paidMember>>,
  nextCard: string,
  afterMs: number
): Promise<void> {
  const card = await stripe.stripe.paymentMethods.attach(nextCard, {
    customer: customer.id,
  });
  await stripe.stripe.subscriptions.update(subscription.id, {
    default_payment_method: card.id,
  });
  const endS = subscription.items.data[0]?.current_period_end;
  if (endS === undefined) throw new Error('no billing period');
  stripe.advance(endS * 1_000 - stripe.now() + afterMs);
}

const REFUNDED = {
  status: 'ended',
  periodEndMs: null,
  endsAtPeriodEnd: false,
} as const;

describe('a refunded subscription has no paid time left', () => {
  test('refunded, then canceled: the cancellation ends it with nothing left', async () => {
    const member = await paidMember();
    await member.refund();
    await member.stripe.stripe.subscriptions.cancel(member.subscription.id);
    const result = await member.read(
      'customer.subscription.deleted',
      member.subscription.id
    );
    expect(result.kind === 'subscription' && result.subscription).toEqual(
      REFUNDED
    );
  });

  test('canceled, then refunded: the refund ends it with nothing left', async () => {
    const member = await paidMember();
    await member.stripe.stripe.subscriptions.cancel(member.subscription.id);
    const charge = await member.refund();
    const result = await member.read('charge.refunded', charge);
    expect(result.kind === 'subscription' && result).toMatchObject({
      subscriptionId: member.subscription.id,
      subscription: REFUNDED,
    });
  });

  test('canceled without a refund: access runs to when it stopped', async () => {
    const member = await paidMember();
    await member.stripe.stripe.subscriptions.cancel(member.subscription.id);
    const result = await member.read(
      'customer.subscription.deleted',
      member.subscription.id
    );
    expect(result.kind === 'subscription' && result.subscription).toEqual({
      status: 'ended',
      periodEndMs: member.stripe.now() - (member.stripe.now() % 1000),
      endsAtPeriodEnd: false,
    });
  });

  test('canceled after a partial refund: paid time is kept', async () => {
    const member = await paidMember();
    await member.refund(100);
    await member.stripe.stripe.subscriptions.cancel(member.subscription.id);
    const result = await member.read(
      'customer.subscription.deleted',
      member.subscription.id
    );
    expect(
      result.kind === 'subscription' && result.subscription.periodEndMs
    ).not.toBeNull();
  });
});

describe('a refund ends the subscription whatever became of the next payment', () => {
  test.each([
    ['failed', 'pm_card_chargeCustomerFail', 2 * HOUR_MS],
    ['is not charged yet', 'pm_card_visa', 0],
  ])('the next payment %s', async (_, card, afterMs) => {
    const member = await paidMember();
    await periodEnds(member, card, afterMs);
    await member.refund();
    await member.stripe.stripe.subscriptions.cancel(member.subscription.id);
    const result = await member.read(
      'customer.subscription.deleted',
      member.subscription.id
    );
    expect(result.kind === 'subscription' && result.subscription).toEqual(
      REFUNDED
    );
  });

  test('canceled after a failed payment without a refund: paid time is kept', async () => {
    const member = await paidMember();
    await periodEnds(member, 'pm_card_chargeCustomerFail', 2 * HOUR_MS);
    await member.stripe.stripe.subscriptions.cancel(member.subscription.id);
    const result = await member.read(
      'customer.subscription.deleted',
      member.subscription.id
    );
    expect(
      result.kind === 'subscription' && result.subscription.periodEndMs
    ).not.toBeNull();
  });
});
