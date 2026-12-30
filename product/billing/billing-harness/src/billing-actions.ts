import { stripePaidCheckoutReturnUrl } from '@platform/payments-shared/checkout-return';
import {
  HARNESS_FIRST_BILLING_PROVIDER,
  HARNESS_SERVER_URL,
} from '@product/app-module-shared/harness-constants';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { Handles } from '@product/test-ids-shared/handles';
import { requireVirtualTime } from '@product/test-world-harness/actions';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { reachAccountMenu } from '@product/test-world-harness/driver-gestures';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import {
  partitioned,
  serverIds,
} from '@product/test-world-harness/observations';
import {
  BILLING_WAIT_MS,
  backOnBilling,
  dismissOfferWelcome,
  payOnCheckoutPage,
  pressBillingButton,
  STRIPE_PAGE,
  TEST_CARD,
} from './billing-gestures';
import type {
  BillingObserveKind,
  EarlierNews,
} from './billing-provider-driver';
import {
  billingProviders,
  customerOf,
  driveProvider,
  expireCardOnFile,
  refundLastPayment,
  repeatEarlierNews,
  runBillingPeriodOn,
  runOutBillingPeriod,
} from './billing-provider-driver';
import { subscriptionEntitlement, subscriptionShown } from './billing-reads';
import { CHECKOUT_HARNESS_ACTIONS } from './checkout-actions';

const WAIT_MS = BILLING_WAIT_MS;

export const openBilling = scenarioAction({
  name: 'openBilling',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await (await reachAccountMenu(ui, WAIT_MS)).tap({ timeoutMs: WAIT_MS });
    await ui.get(Handles.globalMenuSettings).tap({ timeoutMs: WAIT_MS });
    await ui.get(Handles.settingsBilling).tap({ timeoutMs: WAIT_MS });
    await ui.get(Handles.billingScreen).expect.visible({ timeoutMs: WAIT_MS });
  },
});

export const leaveBilling = scenarioAction({
  name: 'leaveBilling',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await (await reachAccountMenu(ui, WAIT_MS)).tap({ timeoutMs: WAIT_MS });
    await ui.get(Handles.globalMenuSettings).tap({ timeoutMs: WAIT_MS });
    await ui.get(Handles.billingScreen).expect.hidden({ timeoutMs: WAIT_MS });
  },
});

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

export const subscribeToOffer = scenarioAction({
  name: 'subscribeToOffer',
  act: async (s, actorId: string) => {
    await pressBillingButton(s, actorId, 'subscribe');
    await payOnCheckoutPage(s, actorId);
    await backOnBilling(s, actorId);
    if (paymentConfirmationsHeld(s)) return;
    await pollUntil(
      s,
      async () => {
        const state = (await subscriptionShown(s, actorId))?.state;
        if (state !== 'trialing' && state !== 'active') return null;
        return (await subscriptionEntitlement(s, actorId)) === 'active'
          ? true
          : null;
      },
      {
        maxMs: WAIT_MS,
        description: 'the new subscription and subscription entitlement',
      }
    );
    await dismissOfferWelcome(s, actorId);
  },
});

export const leaveCheckout = scenarioAction({
  name: 'leaveCheckout',
  act: async (s, actorId: string) => {
    await pressBillingButton(s, actorId, 'subscribe');
    const ui = await actorUi(s, actorId);
    await ui.get(STRIPE_PAGE.checkoutCancel).tap({ timeoutMs: WAIT_MS });
    await ui.get(Handles.billingScreen).expect.visible({ timeoutMs: WAIT_MS });
  },
});

export const manageSubscription = scenarioAction({
  name: 'manageSubscription',
  act: async (s, actorId: string) => {
    await pressBillingButton(s, actorId, 'manage');
    const ui = await actorUi(s, actorId);
    await ui
      .get(STRIPE_PAGE.portalReturn)
      .expect.visible({ timeoutMs: WAIT_MS });
  },
});

type PortalUi = Awaited<ReturnType<typeof actorUi>>;

async function portalConfirmed(ui: PortalUi): Promise<void> {
  await ui.get(STRIPE_PAGE.portalNotice).expect.visible({ timeoutMs: WAIT_MS });
}

async function inPortal(
  s: ProductHarness,
  actorId: string,
  change: (ui: PortalUi) => Promise<void>
): Promise<void> {
  await pressBillingButton(s, actorId, 'manage');
  const ui = await actorUi(s, actorId);
  await change(ui);
  await ui.get(STRIPE_PAGE.portalReturn).tap({ timeoutMs: WAIT_MS });
  await ui.get(Handles.billingScreen).expect.visible({ timeoutMs: WAIT_MS });
}

export const cancelSubscription = scenarioAction({
  name: 'cancelSubscription',
  act: async (s, actorId: string) => {
    await inPortal(s, actorId, async (ui) => {
      await ui
        .get(STRIPE_PAGE.portalCancelSubscription)
        .tap({ timeoutMs: WAIT_MS });
      const [reason] = SUBSCRIPTION_OFFER.portal.cancellationReasons;
      if (reason !== undefined) {
        await ui
          .get(STRIPE_PAGE.portalCancelReason(reason))
          .tap({ timeoutMs: WAIT_MS });
      }
      await ui.get(STRIPE_PAGE.portalCancelConfirm).tap({ timeoutMs: WAIT_MS });
      await portalConfirmed(ui);
    });
  },
});

export const resumeSubscription = scenarioAction({
  name: 'resumeSubscription',
  act: async (s, actorId: string) => {
    await inPortal(s, actorId, async (ui) => {
      await ui.get(STRIPE_PAGE.portalRenew).tap({ timeoutMs: WAIT_MS });
      await portalConfirmed(ui);
    });
  },
});

export const payWithNewCard = scenarioAction({
  name: 'payWithNewCard',
  act: async (s, actorId: string) => {
    await inPortal(s, actorId, async (ui) => {
      await ui
        .get(STRIPE_PAGE.portalAddPaymentMethod)
        .tap({ timeoutMs: WAIT_MS });
      await ui
        .get(STRIPE_PAGE.portalCard)
        .input(TEST_CARD.number, { timeoutMs: WAIT_MS });
      await ui.get(STRIPE_PAGE.portalExpiry).input(TEST_CARD.expiry);
      await ui.get(STRIPE_PAGE.portalCvc).input(TEST_CARD.cvc);
      await ui.get(STRIPE_PAGE.portalZip).input(TEST_CARD.zip);
      await ui.get(STRIPE_PAGE.portalSaveCard).tap({ timeoutMs: WAIT_MS });
      await portalConfirmed(ui);
      await ui.get(STRIPE_PAGE.portalPayInvoice).tap({ timeoutMs: WAIT_MS });
      await portalConfirmed(ui);
    });
  },
});

type OfferPriceKey = keyof typeof SUBSCRIPTION_OFFER.prices;

function isOfferPriceKey(key: string): key is OfferPriceKey {
  return Object.hasOwn(SUBSCRIPTION_OFFER.prices, key);
}

function catalogPriceIdOf(priceKey: string): string {
  return isOfferPriceKey(priceKey)
    ? SUBSCRIPTION_OFFER.prices[priceKey].catalogPriceId
    : priceKey;
}

export const switchSubscriptionInterval = scenarioAction({
  name: 'switchSubscriptionInterval',
  act: async (s, actorId: string, priceKey: string) => {
    const lookupKey = catalogPriceIdOf(priceKey);
    await inPortal(s, actorId, async (ui) => {
      await ui
        .get(STRIPE_PAGE.portalChangeInterval)
        .tap({ timeoutMs: WAIT_MS });
      await ui
        .get(STRIPE_PAGE.portalPriceOption(lookupKey))
        .tap({ timeoutMs: WAIT_MS });
      await ui.get(STRIPE_PAGE.portalContinue).tap({ timeoutMs: WAIT_MS });
      await ui.get(STRIPE_PAGE.portalConfirmUpdate).tap({ timeoutMs: WAIT_MS });
      await portalConfirmed(ui);
    });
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

export const switchPaymentProvider = scenarioAction({
  name: 'switchPaymentProvider',
  act: async (s, providerId: string) => {
    await billingProviders(s).switchCheckout(providerId);
  },
});

const repeatProviderNews = scenarioAction({
  name: 'repeatProviderNews',
  act: async (s, actorId: string, providerId: string, news: EarlierNews) => {
    const accountId = await accountIdOf(s, actorId);
    if (accountId === null) throw new Error(`${actorId} is not signed in`);
    await repeatEarlierNews(s, accountId, providerId, news);
    await s.session.waitForIdle();
  },
});

const advanceBillingClock = scenarioAction({
  name: 'advanceBillingClock',
  act: async (s, _actorId: string, ms: number) => {
    requireVirtualTime(s);
    await s.session.advanceTime(ms);
    await s.session.waitForIdle();
  },
});

export const BILLING_HARNESS_ACTIONS = [
  openBilling,
  subscribeToOffer,
  leaveCheckout,
  manageSubscription,
  cancelSubscription,
  payWithNewCard,
  providerEvent,
  runFreeTrialToDaysLeft,
  checkoutAtProvider,
  resumeSubscription,
  switchSubscriptionInterval,
  observeSubscription,
  switchPaymentProvider,
  repeatProviderNews,
  advanceBillingClock,
  ...CHECKOUT_HARNESS_ACTIONS,
  holdPaymentConfirmations,
  releasePaymentConfirmations,
  cutOffPaymentProvider,
];
