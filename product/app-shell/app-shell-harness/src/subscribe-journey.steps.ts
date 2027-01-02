import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  dismissOfferWelcomeOn,
  enterTestPaymentMethod,
  STRIPE_PAGE,
} from '@product/billing-harness/billing-gestures';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { Handles } from '@product/test-ids-shared/handles';
import { expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';
import type { JourneyGestures, JourneyWorld } from './journey-types';

type JourneyUi = Parameters<JourneyGestures>[0];

const { When, Then } = stepsFor<JourneyWorld>();

const BILLING_SETTLE_POLL_MS = 250;

async function waitForBillingState(
  w: JourneyWorld,
  expectedState: string
): Promise<void> {
  const deadline = (await w.journey.now()) + JOURNEY_WAIT_MS;
  let lastState: string | null = null;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    let matched = false;
    await w.journey.act(`check billing state ${expectedState}`, async (ui) => {
      await expectVisible(ui, Handles.billingScreen);
      const status = ui.get(Handles.billingStatus);
      lastState = await status.attribute('data-state');
      if (lastState === expectedState) {
        matched = true;
        return;
      }
      await dismissOfferWelcomeOn(ui);
    });
    if (matched) return;
    if ((await w.journey.now()) >= deadline) break;
    await w.journey.elapse(BILLING_SETTLE_POLL_MS);
  }
  throw new Error(
    `Expected billing status data-state="${expectedState}", got ${JSON.stringify(lastState)}`
  );
}

async function startCheckoutAndPay(ui: JourneyUi): Promise<void> {
  await dismissOfferWelcomeOn(ui);
  await ui
    .get(Handles.billingSubscribe)
    .wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
  await tap(ui, Handles.billingSubscribe);
  await ui
    .get(STRIPE_PAGE.checkoutCard)
    .wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
  await enterTestPaymentMethod(ui);
  await tap(ui, STRIPE_PAGE.checkoutPay);
  await expectVisible(ui, Handles.billingScreen);
}

async function openPortalAndCancel(ui: JourneyUi): Promise<void> {
  await dismissOfferWelcomeOn(ui);
  await ui
    .get(Handles.billingManage)
    .wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
  await tap(ui, Handles.billingManage);
  await expectVisible(ui, STRIPE_PAGE.portalCancelSubscription);
  await tap(ui, STRIPE_PAGE.portalCancelSubscription);
  const reason = SUBSCRIPTION_OFFER.portal.cancellationReasons[0];
  if (reason !== undefined) {
    await expectVisible(ui, STRIPE_PAGE.portalCancelReason(reason));
    await tap(ui, STRIPE_PAGE.portalCancelReason(reason));
  }
  await expectVisible(ui, STRIPE_PAGE.portalCancelConfirm);
  await tap(ui, STRIPE_PAGE.portalCancelConfirm);
  await expectVisible(ui, STRIPE_PAGE.portalNotice);
  await tap(ui, STRIPE_PAGE.portalReturn);
  await expectVisible(ui, Handles.billingScreen);
}

When('they subscribe with a payment card at checkout', async (w) => {
  await w.journey.act('subscribeAtCheckout', startCheckoutAndPay);
});

Then('their subscription is active in the free trial', async (w) => {
  await waitForBillingState(w, 'trialing');
  await w.journey.act('dismissWelcomeAfterTrial', async (ui) => {
    await dismissOfferWelcomeOn(ui);
    const entitlement = await ui
      .get(Handles.subscriptionEntitlement)
      .attribute('data-entitlement');
    if (entitlement !== 'active') {
      throw new Error(
        `Expected active subscription entitlement, got ${JSON.stringify(entitlement)}`
      );
    }
  });
});

When('they cancel the subscription in the billing portal', async (w) => {
  await w.journey.act('cancelInBillingPortal', openPortalAndCancel);
});

Then('the subscription is set to end at the period end', async (w) => {
  await waitForBillingState(w, 'canceling');
});
