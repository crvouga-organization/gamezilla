// @io-wall-ok clock

import sql from '@platform/sql-shared/sql';
import { HARNESS_FIRST_BILLING_PROVIDER } from '@product/app-module-shared/harness-constants';
import { billingCustomerLinkProvider } from '@product/auth-shared/external-account-providers';
import { ExternalAccountRepository } from '@product/auth-shared/external-account-repository';
import { letTimePass } from '@product/test-world-harness/actions';
import {
  type HarnessBillingProvider,
  type HarnessBillingProviders,
  renewalChargedMs,
} from '@product/test-world-harness/billing';
import {
  type ProductHarness,
  productExtra,
} from '@product/test-world-harness/harness';
import { providerFaults } from '@product/test-world-harness/stack-billing';
import {
  type LocalFixtureStack,
  withFixtureDatabase,
} from '@product/test-world-harness/stack-fixtures';
import type Stripe from 'stripe';

const DAY_MS = 24 * 60 * 60 * 1000;

const ENDED_STATUSES: ReadonlySet<string> = new Set([
  'canceled',
  'unpaid',
  'incomplete_expired',
]);

const TEST_CARDS = {
  visa: 'pm_card_visa',
  chargeCustomerFail: 'pm_card_chargeCustomerFail',
  expired: 'pm_card_chargeDeclinedExpiredCard',
} as const;

export const BILLING_OBSERVE_KINDS = [
  'period_end',
  'payment_failed',
  'payment_recovered',
  'payment_retries_exhausted',
  'cancel_at_period_end',
  'resume',
  'cancel_now',
  'switch_interval',
  'redeliver_last_event',
] as const;

export type BillingObserveKind = (typeof BILLING_OBSERVE_KINDS)[number];

export function billingProviders(s: ProductHarness): HarnessBillingProviders {
  const providers = s.harness.billing;
  if (providers === null) {
    throw new Error('billing: this harness composes no payment provider');
  }
  return providers;
}

export function subscriptionStripe(
  s: ProductHarness,
  provider: HarnessBillingProvider
): Stripe {
  return provider.id === HARNESS_FIRST_BILLING_PROVIDER
    ? (productExtra(s).stackStripe ?? provider.stripe)
    : provider.stripe;
}

export async function customerAt(
  s: ProductHarness,
  accountId: string,
  provider: HarnessBillingProvider
): Promise<string | null> {
  return await new ExternalAccountRepository(
    s.harness.serverSql.sqlClient
  ).readExternalAccountId(accountId, billingCustomerLinkProvider(provider.id));
}

export async function subscriptionProviderOf(
  s: ProductHarness,
  accountId: string
): Promise<HarnessBillingProvider> {
  const providers = billingProviders(s);
  for (const provider of providers.all()) {
    const customer = await customerAt(s, accountId, provider);
    if (customer === null) continue;
    const latest = (
      await providerSubscriptions(customer, subscriptionStripe(s, provider))
    )[0];
    if (latest !== undefined && !ENDED_STATUSES.has(latest.status)) {
      return provider;
    }
  }
  return providers.checkout();
}

export async function customerOf(
  s: ProductHarness,
  accountId: string,
  provider?: HarnessBillingProvider
): Promise<string> {
  const at = provider ?? (await subscriptionProviderOf(s, accountId));
  const customer = await customerAt(s, accountId, at);
  if (customer === null) {
    throw new Error(`billing: ${accountId} has no customer at ${at.id}`);
  }
  return customer;
}

export async function providerSubscriptions(
  customer: string,
  stripe: Stripe
): Promise<readonly Stripe.Subscription[]> {
  const list = await stripe.subscriptions.list({
    customer,
    status: 'all',
    limit: 100,
  });
  return list.data;
}

export async function subscriptionsEverywhere(
  s: ProductHarness,
  accountId: string
): Promise<
  readonly {
    readonly provider: HarnessBillingProvider;
    readonly subscriptions: readonly Stripe.Subscription[];
  }[]
> {
  const found = [];
  for (const provider of billingProviders(s).all()) {
    const customer = await customerAt(s, accountId, provider);
    if (customer === null) continue;
    found.push({
      provider,
      subscriptions: await providerSubscriptions(
        customer,
        subscriptionStripe(s, provider)
      ),
    });
  }
  return found;
}

type At = {
  readonly provider: HarnessBillingProvider;
  readonly stripe: Stripe;
  readonly customer: string;
};

type Subscriber = Pick<At, 'customer' | 'stripe'>;
async function latestSubscription(
  at: Subscriber
): Promise<Stripe.Subscription> {
  const subscription = (await providerSubscriptions(at.customer, at.stripe))[0];
  if (subscription === undefined) throw new Error('billing: no subscription');
  return subscription;
}

function periodEndMs(subscription: Stripe.Subscription): number {
  return (subscription.items.data[0]?.current_period_end ?? 0) * 1000;
}

async function useCard(at: Subscriber, card: string): Promise<void> {
  const method = await at.stripe.paymentMethods.attach(card, {
    customer: at.customer,
  });
  await at.stripe.customers.update(at.customer, {
    invoice_settings: { default_payment_method: method.id },
  });
  const subscription = await latestSubscription(at);
  await at.stripe.subscriptions.update(subscription.id, {
    default_payment_method: method.id,
  });
}

async function runProviderClockTo(at: At, ms: number): Promise<void> {
  if (
    at.stripe === at.provider.stripe &&
    at.provider.advanceSubscriptionClock
  ) {
    await at.provider.advanceSubscriptionClock(
      await latestSubscription(at),
      ms
    );
    return;
  }
  if (at.stripe !== at.provider.stripe) {
    const subscription = await latestSubscription(at);
    const clock = subscription.test_clock;
    if (clock === null) {
      throw new Error(
        'Advancing time on a shared Stripe account requires a customer test clock'
      );
    }
    await at.stripe.testHelpers.testClocks.advance(
      typeof clock === 'string' ? clock : clock.id,
      {
        frozen_time: Math.floor(ms / 1000),
      }
    );
    return;
  }
  const ahead = ms - at.provider.now();
  if (ahead > 0) await at.provider.advanceClock(ahead);
}

async function runOutPeriodAtProvider(at: At): Promise<void> {
  const subscription = await latestSubscription(at);
  if (subscription.status === 'trialing') {
    if (at.stripe === at.provider.stripe && at.provider.endSubscriptionTrial) {
      await at.provider.endSubscriptionTrial(subscription);
      return;
    }
    if (at.stripe !== at.provider.stripe) {
      await at.stripe.subscriptions.update(subscription.id, {
        trial_end: 'now',
      });
      return;
    }
  }
  await runProviderClockTo(at, renewalChargedMs(periodEndMs(subscription)));
}

type Step = (at: At) => Promise<void>;

const STEPS: Readonly<Record<BillingObserveKind, Step>> = {
  period_end: runOutPeriodAtProvider,
  payment_failed: async (at) => {
    await useCard(at, TEST_CARDS.chargeCustomerFail);
    await runOutPeriodAtProvider(at);
  },
  payment_recovered: recoverPayment,
  payment_retries_exhausted: async (at) => {
    await runProviderClockTo(at, at.provider.now() + 8 * DAY_MS);
    const subscription = await latestSubscription(at);
    if (!ENDED_STATUSES.has(subscription.status)) {
      await at.stripe.subscriptions.cancel(subscription.id);
    }
  },
  cancel_at_period_end: async (at) => {
    const { id } = await latestSubscription(at);
    await at.stripe.subscriptions.update(id, { cancel_at_period_end: true });
  },
  resume: async (at) => {
    const { id } = await latestSubscription(at);
    await at.stripe.subscriptions.update(id, { cancel_at_period_end: false });
  },
  cancel_now: async (at) => {
    const { id } = await latestSubscription(at);
    await at.stripe.subscriptions.cancel(id);
  },
  switch_interval: async (at) => {
    const subscription = await latestSubscription(at);
    const item = subscription.items.data[0];
    const offer = at.provider.offer;
    const target = offer.switchablePriceKeys
      .map((key) => offer.prices[key]?.catalogPriceId)
      .find((lookupKey) => lookupKey !== item?.price.lookup_key);
    if (item === undefined || target === undefined) {
      throw new Error('billing: no other interval to switch to');
    }
    const prices = await at.stripe.prices.list({
      lookup_keys: [target],
      limit: 1,
    });
    const price = prices.data[0]?.id;
    if (price === undefined) throw new Error(`billing: no price ${target}`);
    await at.stripe.subscriptions.update(subscription.id, {
      items: [{ id: item.id, price }],
      proration_behavior: 'always_invoice',
    });
  },
  redeliver_last_event: async (at) => {
    const events = await at.stripe.events.list({
      type: 'customer.subscription.updated',
      limit: 1,
    });
    const event = events.data[0];
    if (event !== undefined) at.provider.resendEvent(event.id);
  },
};

async function atSubscriptionProvider(
  s: ProductHarness,
  accountId: string
): Promise<At> {
  const provider = await subscriptionProviderOf(s, accountId);
  return {
    provider,
    stripe: subscriptionStripe(s, provider),
    customer: await customerOf(s, accountId, provider),
  };
}

export async function driveProvider(
  s: ProductHarness,
  accountId: string,
  kind: BillingObserveKind
): Promise<void> {
  await STEPS[kind](await atSubscriptionProvider(s, accountId));
}

export async function refundLastPayment(
  s: ProductHarness,
  accountId: string
): Promise<void> {
  return refundAndCancel(await atSubscriptionProvider(s, accountId));
}
async function refundAndCancel(at: Subscriber) {
  const intents = await at.stripe.paymentIntents.list({
    customer: at.customer,
    limit: 100,
  });
  const paid = intents.data.find(
    (intent) => intent.status === 'succeeded' && intent.amount_received > 0
  );
  if (paid === undefined) throw new Error('billing: no payment to refund');
  await at.stripe.refunds.create({ payment_intent: paid.id });
  const subscription = await latestSubscription(at);
  if (!ENDED_STATUSES.has(subscription.status)) {
    await at.stripe.subscriptions.cancel(subscription.id);
  }
}

export async function expireCardOnFile(
  s: ProductHarness,
  accountId: string
): Promise<void> {
  await useCard(await atSubscriptionProvider(s, accountId), TEST_CARDS.expired);
}

export async function runBillingPeriodOn(
  s: ProductHarness,
  accountId: string,
  leftMs: number
): Promise<void> {
  const at = await atSubscriptionProvider(s, accountId);
  const endMs = periodEndMs(await latestSubscription(at));
  const gapMs = endMs - at.provider.now() - leftMs;
  if (gapMs > 0) await Promise.resolve(letTimePass.act(s, gapMs));
  await latestSubscription(at);
}

export async function runOutBillingPeriod(
  s: ProductHarness,
  accountId: string
): Promise<void> {
  await runBillingPeriodOn(s, accountId, 0);
}

export async function providerTrialEndMs(
  s: ProductHarness,
  accountId: string
): Promise<number | null> {
  const { trial_end } = await latestSubscription(
    await atSubscriptionProvider(s, accountId)
  );
  return trial_end === null ? null : trial_end * 1000;
}

export async function providerPeriodEndMs(
  s: ProductHarness,
  accountId: string
): Promise<number> {
  return periodEndMs(
    await latestSubscription(await atSubscriptionProvider(s, accountId))
  );
}

export type EarlierNews = {
  readonly back: number;
};

function customerFieldOf(object: unknown): unknown {
  return typeof object === 'object' && object !== null && 'customer' in object
    ? object.customer
    : undefined;
}

function aboutCustomer(event: Stripe.Event, customer: string): boolean {
  if (!event.type.startsWith('customer.subscription.')) return false;
  return customerFieldOf(event.data.object) === customer;
}

export async function repeatEarlierNews(
  s: ProductHarness,
  accountId: string,
  providerId: string,
  news: EarlierNews
): Promise<void> {
  const provider = billingProviders(s).get(providerId);
  if (provider === undefined) {
    throw new Error(`billing: no payment provider ${providerId}`);
  }
  const customer = await customerAt(s, accountId, provider);
  if (customer === null) return;
  const events = (
    await provider.stripe.events.list({ limit: 100 })
  ).data.filter((event) => aboutCustomer(event, customer));
  const event = events[Math.min(news.back, events.length - 1)];
  if (event === undefined) return;
  provider.resendEvent(event.id);
}

async function recoverPayment(at: Subscriber) {
  await useCard(at, TEST_CARDS.visa);
  const invoice = (await latestSubscription(at)).latest_invoice;
  const id = typeof invoice === 'string' ? invoice : invoice?.id;
  if (id !== undefined) await at.stripe.invoices.pay(id);
}

export async function localSubscriber(origin: string) {
  const { localBillingClient, advanceLocalBillingClock } = await import(
    '@product/test-world-harness/stack-billing'
  );
  const stripe = localBillingClient(origin);
  const list = await stripe.subscriptions.list({ status: 'all', limit: 2 });
  const subscription = list.data[0];
  if (
    list.data.length !== 1 ||
    !subscription ||
    typeof subscription.customer !== 'string' ||
    subscription.livemode
  )
    throw Error('Expected exactly one simulated subscription');
  const at = { stripe, customer: subscription.customer };
  return {
    async endTrial(card?: 'expired' | 'chargeCustomerFail') {
      if (subscription.status !== 'trialing')
        throw Error('Expected an isolated test trial');
      if (card) await useCard(at, TEST_CARDS[card]);
      await stripe.subscriptions.update(subscription.id, { trial_end: 'now' });
      await advanceLocalBillingClock(origin, renewalChargedMs(0));
      const invoices = await stripe.invoices.list({
        customer: at.customer,
        limit: 2,
      });
      const due = invoices.data.find((i) => i.amount_due > 0);
      if (!due || due.status !== (card ? 'open' : 'paid'))
        throw Error('Expected a finalized renewal invoice, got ' + due?.status);
    },
    async status() {
      return (await latestSubscription(at)).status;
    },
    recover: () => recoverPayment(at),
    refund: () => refundAndCancel(at),
  };
}

export function providerOutage(stack: LocalFixtureStack) {
  const control = (method: 'POST' | 'GET' | 'DELETE') =>
    providerFaults(stack.billing, method);
  return {
    start: () => control('POST'),
    stop: () => control('DELETE'),
    hits: () => control('GET'),
    agePeriod: (days: 6 | 8) =>
      withFixtureDatabase(stack, (db) =>
        db.transaction(async (tx) => {
          const now = Date.now();
          const end = now - days * DAY_MS;
          const period = new Date(end).toISOString();
          const previous = new Date(end - 30 * DAY_MS).toISOString();
          const changed = await tx.query(sql<{
            id: string;
          }>`UPDATE billing_subscriptions SET
       current_period_end=${period}, confirmed_at=${previous}, read_at=${previous},
       updated_at=${new Date(now).toISOString()}
       WHERE status='active' AND deleted_at IS NULL AND provider='stripe'
       RETURNING id`);
          if (changed.length !== 1)
            throw Error('Expected one paid local subscription');
        })
      ),
  };
}
