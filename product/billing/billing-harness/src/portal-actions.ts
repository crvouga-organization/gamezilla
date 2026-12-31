import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  BILLING_WAIT_MS,
  pressBillingButton,
  STRIPE_PAGE,
  TEST_CARD,
} from './billing-gestures';

type PortalUi = Awaited<ReturnType<typeof actorUi>>;

async function portalConfirmed(ui: PortalUi): Promise<void> {
  await ui
    .get(STRIPE_PAGE.portalNotice)
    .expect.visible({ timeoutMs: BILLING_WAIT_MS });
}

async function inPortal(
  s: ProductHarness,
  actorId: string,
  change: (ui: PortalUi) => Promise<void>
): Promise<void> {
  await pressBillingButton(s, actorId, 'manage');
  const ui = await actorUi(s, actorId);
  await change(ui);
  await ui.get(STRIPE_PAGE.portalReturn).tap({ timeoutMs: BILLING_WAIT_MS });
  await ui
    .get(Handles.billingScreen)
    .expect.visible({ timeoutMs: BILLING_WAIT_MS });
}

export const cancelSubscription = scenarioAction({
  name: 'cancelSubscription',
  act: async (s, actorId: string) => {
    await inPortal(s, actorId, async (ui) => {
      await ui
        .get(STRIPE_PAGE.portalCancelSubscription)
        .tap({ timeoutMs: BILLING_WAIT_MS });
      const [reason] = SUBSCRIPTION_OFFER.portal.cancellationReasons;
      if (reason !== undefined) {
        await ui
          .get(STRIPE_PAGE.portalCancelReason(reason))
          .tap({ timeoutMs: BILLING_WAIT_MS });
      }
      await ui
        .get(STRIPE_PAGE.portalCancelConfirm)
        .tap({ timeoutMs: BILLING_WAIT_MS });
      await portalConfirmed(ui);
    });
  },
});

export const resumeSubscription = scenarioAction({
  name: 'resumeSubscription',
  act: async (s, actorId: string) => {
    await inPortal(s, actorId, async (ui) => {
      await ui.get(STRIPE_PAGE.portalRenew).tap({ timeoutMs: BILLING_WAIT_MS });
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
        .tap({ timeoutMs: BILLING_WAIT_MS });
      await ui
        .get(STRIPE_PAGE.portalCard)
        .input(TEST_CARD.number, { timeoutMs: BILLING_WAIT_MS });
      await ui.get(STRIPE_PAGE.portalExpiry).input(TEST_CARD.expiry);
      await ui.get(STRIPE_PAGE.portalCvc).input(TEST_CARD.cvc);
      await ui.get(STRIPE_PAGE.portalZip).input(TEST_CARD.zip);
      await ui
        .get(STRIPE_PAGE.portalSaveCard)
        .tap({ timeoutMs: BILLING_WAIT_MS });
      await portalConfirmed(ui);
      await ui
        .get(STRIPE_PAGE.portalPayInvoice)
        .tap({ timeoutMs: BILLING_WAIT_MS });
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
        .tap({ timeoutMs: BILLING_WAIT_MS });
      await ui
        .get(STRIPE_PAGE.portalPriceOption(lookupKey))
        .tap({ timeoutMs: BILLING_WAIT_MS });
      await ui
        .get(STRIPE_PAGE.portalContinue)
        .tap({ timeoutMs: BILLING_WAIT_MS });
      await ui
        .get(STRIPE_PAGE.portalConfirmUpdate)
        .tap({ timeoutMs: BILLING_WAIT_MS });
      await portalConfirmed(ui);
    });
  },
});
