import { Handles } from '@product/test-ids-shared/handles';
import { requireVirtualTime } from '@product/test-world-harness/actions';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { reachAccountMenu } from '@product/test-world-harness/driver-gestures';
import { accountIdOf } from '@product/test-world-harness/identity';
import {
  BILLING_WAIT_MS,
  backOnBilling,
  dismissOfferWelcome,
  payOnCheckoutPage,
  pressBillingButton,
  STRIPE_PAGE,
} from './billing-gestures';
import { type EarlierNews, repeatEarlierNews } from './billing-provider-driver';
import { subscriptionEntitlement, subscriptionShown } from './billing-reads';
import { CHECKOUT_HARNESS_ACTIONS } from './checkout-actions';
import {
  cancelSubscription,
  payWithNewCard,
  resumeSubscription,
  switchSubscriptionInterval,
} from './portal-actions';
import {
  checkoutAtProvider,
  cutOffPaymentProvider,
  holdPaymentConfirmations,
  observeSubscription,
  paymentConfirmationsHeld,
  providerEvent,
  releasePaymentConfirmations,
  runFreeTrialToDaysLeft,
} from './provider-scenarios';
import { billingProviders } from './subscriber-accounts';

export const openBilling = scenarioAction({
  name: 'openBilling',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await (await reachAccountMenu(ui, BILLING_WAIT_MS)).tap({
      timeoutMs: BILLING_WAIT_MS,
    });
    await ui
      .get(Handles.globalMenuSettings)
      .tap({ timeoutMs: BILLING_WAIT_MS });
    await ui.get(Handles.settingsBilling).tap({ timeoutMs: BILLING_WAIT_MS });
    await ui
      .get(Handles.billingScreen)
      .expect.visible({ timeoutMs: BILLING_WAIT_MS });
  },
});

export const leaveBilling = scenarioAction({
  name: 'leaveBilling',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await (await reachAccountMenu(ui, BILLING_WAIT_MS)).tap({
      timeoutMs: BILLING_WAIT_MS,
    });
    await ui
      .get(Handles.globalMenuSettings)
      .tap({ timeoutMs: BILLING_WAIT_MS });
    await ui
      .get(Handles.billingScreen)
      .expect.hidden({ timeoutMs: BILLING_WAIT_MS });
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
        maxMs: BILLING_WAIT_MS,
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
    await ui
      .get(STRIPE_PAGE.checkoutCancel)
      .tap({ timeoutMs: BILLING_WAIT_MS });
    await ui
      .get(Handles.billingScreen)
      .expect.visible({ timeoutMs: BILLING_WAIT_MS });
  },
});

export const manageSubscription = scenarioAction({
  name: 'manageSubscription',
  act: async (s, actorId: string) => {
    await pressBillingButton(s, actorId, 'manage');
    const ui = await actorUi(s, actorId);
    await ui
      .get(STRIPE_PAGE.portalReturn)
      .expect.visible({ timeoutMs: BILLING_WAIT_MS });
  },
});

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
