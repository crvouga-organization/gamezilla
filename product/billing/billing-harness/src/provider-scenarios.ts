import { stripePaidCheckoutReturnUrl } from '@platform/payments-shared/checkout-return';
import { HARNESS_FIRST_BILLING_PROVIDER } from '@product/app-module-shared/billing-fixtures';
import { HARNESS_SERVER_URL } from '@product/app-module-shared/harness-constants';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import {
  partitioned,
  serverIds,
} from '@product/test-world-harness/observations';
import { TEST_CARD } from './billing-gestures';
import {
  type BillingObserveKind,
  driveProvider,
  expireCardOnFile,
  refundLastPayment,
  runBillingPeriodOn,
  runOutBillingPeriod,
} from './billing-provider-driver';
import { billingProviders, customerOf } from './subscriber-accounts';

function confirmationLinks(
  s: ProductHarness
): readonly (readonly [string, string])[] {
  return billingProviders(s)
    .all()
    .map((provider) => [provider.netNode, s.harness.loadBalancer.id] as const);
}

export function paymentConfirmationsHeld(s: ProductHarness): boolean {
  const cut = new Set(partitioned(s));
  return confirmationLinks(s).some(
    ([a, b]) => cut.has(`${a}|${b}`) || cut.has(`${b}|${a}`)
  );
}

export const holdPaymentConfirmations = scenarioAction({
  name: 'holdPaymentConfirmations',
  act: (s) => {
    for (const [provider, app] of confirmationLinks(s)) {
      s.session.network.partition(provider, app);
      s.harness.partition(provider, app);
    }
  },
});

export const releasePaymentConfirmations = scenarioAction({
  name: 'releasePaymentConfirmations',
  act: async (s) => {
    for (const [provider, app] of confirmationLinks(s)) {
      s.session.network.heal(provider, app);
      s.harness.heal(provider, app);
      for (const server of serverIds(s)) {
        s.session.network.heal(server, provider);
        s.harness.heal(server, provider);
      }
    }
    await s.session.waitForIdle();
  },
});

export const cutOffPaymentProvider = scenarioAction({
  name: 'cutOffPaymentProvider',
  act: (s) => {
    for (const [provider, app] of confirmationLinks(s)) {
      s.session.network.partition(provider, app);
      s.harness.partition(provider, app);
      for (const server of serverIds(s)) {
        s.session.network.partition(server, provider);
        s.harness.partition(server, provider);
      }
    }
  },
});

export const observeSubscription = scenarioAction({
  name: 'observeSubscription',
  act: async (s, actorId: string, kind: BillingObserveKind) => {
    const accountId = await accountIdOf(s, actorId);
    if (accountId === null) return;
    await driveProvider(s, accountId, kind);
    await s.session.waitForIdle();
  },
});

const PROVIDER_EVENTS = {
  refund: refundLastPayment,
  expire_card: expireCardOnFile,
  run_out_period: runOutBillingPeriod,
} as const;

export type ProviderEvent = keyof typeof PROVIDER_EVENTS;

export const providerEvent = scenarioAction({
  name: 'providerEvent',
  act: async (s, actorId: string, event: ProviderEvent) => {
    const accountId = await accountIdOf(s, actorId);
    if (accountId === null) throw new Error(`${actorId} is not signed in`);
    await PROVIDER_EVENTS[event](s, accountId);
    await s.session.waitForIdle();
  },
});

const DAY_MS = 24 * 60 * 60 * 1000;

export const runFreeTrialToDaysLeft = scenarioAction({
  name: 'runFreeTrialToDaysLeft',
  act: async (s, actorId: string, days: number) => {
    const accountId = await accountIdOf(s, actorId);
    if (accountId === null) throw new Error(`${actorId} is not signed in`);
    await runBillingPeriodOn(s, accountId, days * DAY_MS);
    await s.session.waitForIdle();
  },
});

export const checkoutAtProvider = scenarioAction({
  name: 'checkoutAtProvider',
  act: async (s, actorId: string) => {
    const accountId = await accountIdOf(s, actorId);
    if (accountId === null) return;
    const provider = billingProviders(s).checkout();
    const spec = SUBSCRIPTION_OFFER.prices[SUBSCRIPTION_OFFER.defaultPriceKey];
    const prices = await provider.stripe.prices.list({
      lookup_keys: [spec.catalogPriceId],
      limit: 1,
    });
    const price = prices.data[0]?.id;
    if (price === undefined) {
      throw new Error(`billing: no price ${spec.catalogPriceId}`);
    }
    const returnUrl = `${HARNESS_SERVER_URL}${SUBSCRIPTION_OFFER.portal.defaultReturnUrlPath}`;
    const session = await provider.stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: await customerOf(s, accountId, provider),
      client_reference_id: accountId,
      line_items: [{ price, quantity: 1 }],
      success_url: stripePaidCheckoutReturnUrl(returnUrl),
      cancel_url: returnUrl,
      subscription_data: {
        metadata: { accountId },
        trial_period_days: spec.trialPeriodDays,
      },
    });
    const completed = await provider.fetch(
      `${provider.origin}/__admin/checkout/sessions/${session.id}/complete`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ card: TEST_CARD.number }),
      }
    );
    if (!completed.ok) {
      throw new Error(
        `billing: completing checkout ${session.id} → ${String(completed.status)}: ${await completed.text()}`
      );
    }
    await s.session.waitForIdle();
  },
});

export const FIRST_PAYMENT_PROVIDER = HARNESS_FIRST_BILLING_PROVIDER;
export const SECOND_PAYMENT_PROVIDER = 'stripe-second';
