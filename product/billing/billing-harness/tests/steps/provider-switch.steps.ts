import { expect } from 'bun:test';
import {
  manageSubscription,
  openBilling,
  subscribeToOffer,
  switchPaymentProvider,
} from '@product/billing-harness/billing-actions';
import {
  checkoutProvider,
  providerPageShown,
  subscriptionShown,
} from '@product/billing-harness/billing-reads';
import {
  FIRST_PAYMENT_PROVIDER,
  observeSubscription,
  SECOND_PAYMENT_PROVIDER,
} from '@product/billing-harness/provider-scenarios';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import { accountIdOf } from '@product/test-world-harness/identity';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const SHOWN_WAIT = { maxMs: 60_000, stepMs: 1_000 } as const;

async function switchProvider(w: HarnessWorld): Promise<void> {
  const now = await w.s.read(checkoutProvider);
  await w.s.apply(
    switchPaymentProvider,
    now === FIRST_PAYMENT_PROVIDER
      ? SECOND_PAYMENT_PROVIDER
      : FIRST_PAYMENT_PROVIDER
  );
}

async function subscribe(w: HarnessWorld, actor: Actor): Promise<void> {
  if ((await w.s.read(accountIdOf, actor)) === null) {
    await w.s.apply(signInWithGoogle, actor);
  }
  await w.s.apply(openBilling, actor);
  await w.s.apply(subscribeToOffer, actor);
}

async function endSubscription(w: HarnessWorld, actor: Actor): Promise<void> {
  await w.s.apply(observeSubscription, actor, 'cancel_now');
  await w.s.until((harness) => subscriptionShown(harness, actor), {
    ...SHOWN_WAIT,
    pred: (shown) => shown?.state === 'ended',
  });
}

async function expectPortalAt(
  w: HarnessWorld,
  actor: Actor,
  provider: string
): Promise<void> {
  await w.s.apply(manageSubscription, actor);
  expect(await w.s.read(providerPageShown, actor)).toBe(provider);
}

When('the team switches payment provider', async (w) => {
  await switchProvider(w);
});

Given('the team has switched payment provider', async (w) => {
  await switchProvider(w);
});

Given('the team has switched back to the first payment provider', async (w) => {
  await w.s.apply(switchPaymentProvider, FIRST_PAYMENT_PROVIDER);
});

Given(
  "{actor}'s subscriptions have ended at both payment providers",
  async (w, actor: Actor) => {
    await subscribe(w, actor);
    await endSubscription(w, actor);
    await w.s.apply(switchPaymentProvider, SECOND_PAYMENT_PROVIDER);
    await subscribe(w, actor);
    await endSubscription(w, actor);
  }
);

Then(
  "{actor}'s billing portal is the first payment provider's",
  async (w, actor: Actor) => {
    await expectPortalAt(w, actor, FIRST_PAYMENT_PROVIDER);
  }
);

Then(
  "{actor}'s billing portal is the second payment provider's",
  async (w, actor: Actor) => {
    await expectPortalAt(w, actor, SECOND_PAYMENT_PROVIDER);
  }
);
