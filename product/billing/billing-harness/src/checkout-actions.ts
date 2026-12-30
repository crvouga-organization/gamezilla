import { letTimePass } from '@product/test-world-harness/actions';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { HARNESS_LOAD_BALANCER_ID } from '@product/test-world-harness/load-balancer';
import {
  BILLING_WAIT_MS,
  backOnBilling,
  enterTestPaymentMethod,
  payOnCheckoutPage,
  pressBillingButton,
  releaseConfirmationLookups,
  STRIPE_PAGE,
} from './billing-gestures';
import { billingProviders } from './billing-provider-driver';
import {
  billingButtonEnabled,
  subscribeRefusalShown,
  subscriptionEntitlement,
} from './billing-reads';

export const fillTestCheckout = scenarioAction({
  name: 'fillTestCheckout',
  act: async (s, actor: string) =>
    enterTestPaymentMethod(await actorUi(s, actor)),
});
export const returnFromPortal = scenarioAction({
  name: 'returnFromPortal',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await ui.get(STRIPE_PAGE.portalReturn).tap({ timeoutMs: BILLING_WAIT_MS });
    await backOnBilling(s, actor);
    await ui
      .get(STRIPE_PAGE.portalReturn)
      .expect.hidden({ timeoutMs: BILLING_WAIT_MS });
  },
});

export async function onCheckout(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  return await ui.get(STRIPE_PAGE.checkoutCard).isVisible();
}

export const openCheckout = scenarioAction({
  name: 'openCheckout',
  act: async (s, actorId: string) => {
    await pressBillingButton(s, actorId, 'subscribe');
    await pollUntil(
      s,
      async () => ((await onCheckout(s, actorId)) ? true : null),
      { maxMs: BILLING_WAIT_MS, description: 'the provider checkout to open' }
    );
  },
});

export const goBackFromCheckout = scenarioAction({
  name: 'goBackFromCheckout',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await ui
      .get(STRIPE_PAGE.checkoutCancel)
      .tap({ timeoutMs: BILLING_WAIT_MS });
    await backOnBilling(s, actorId);
  },
});

export const payAtCheckoutUnconfirmed = scenarioAction({
  name: 'payAtCheckoutUnconfirmed',
  act: async (s, actorId: string) => {
    const provider = billingProviders(s).checkout();
    s.session.network.partition(provider.netNode, HARNESS_LOAD_BALANCER_ID);
    s.harness.partition(provider.netNode, HARNESS_LOAD_BALANCER_ID);
    await pressBillingButton(s, actorId, 'subscribe');
    await payOnCheckoutPage(s, actorId);
    await backOnBilling(s, actorId);
  },
});

const SUBSCRIBE_AGAIN_PATIENCE_MS = 5 * 60_000;
const SUBSCRIBE_AGAIN_HOP_MS = 30_000;
const SUBSCRIBE_AGAIN_HOPS = Math.ceil(
  SUBSCRIBE_AGAIN_PATIENCE_MS / SUBSCRIBE_AGAIN_HOP_MS
);

async function appKnowsTheSubscription(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return (await subscriptionEntitlement(s, actorId)) === 'active';
}

async function waitForSubscribeOffer(
  s: ProductHarness,
  actorId: string
): Promise<void> {
  for (let hop = 0; hop < SUBSCRIBE_AGAIN_HOPS; hop += 1) {
    if (await billingButtonEnabled(s, actorId, 'subscribe')) return;
    if (await appKnowsTheSubscription(s, actorId)) return;
    await Promise.resolve(letTimePass.act(s, SUBSCRIBE_AGAIN_HOP_MS));
  }
}

export const trySubscribingAgain = scenarioAction({
  name: 'trySubscribingAgain',
  act: async (s, actorId: string) => {
    releaseConfirmationLookups(s);
    await waitForSubscribeOffer(s, actorId);
    if (await appKnowsTheSubscription(s, actorId)) return;
    await pressBillingButton(s, actorId, 'subscribe');
    const outcome = await pollUntil(
      s,
      async () => {
        if (await onCheckout(s, actorId)) return 'checkout';
        if (await subscribeRefusalShown(s, actorId)) {
          return 'refused';
        }
        return (await appKnowsTheSubscription(s, actorId)) ? 'refused' : null;
      },
      {
        maxMs: BILLING_WAIT_MS,
        description: 'a checkout to open or subscribing to be refused',
      }
    );
    if (outcome === 'refused') return;
    await payOnCheckoutPage(s, actorId);
    await backOnBilling(s, actorId);
  },
});

export const CHECKOUT_HARNESS_ACTIONS = [
  fillTestCheckout,
  returnFromPortal,
  openCheckout,
  goBackFromCheckout,
  payAtCheckoutUnconfirmed,
  trySubscribingAgain,
];
