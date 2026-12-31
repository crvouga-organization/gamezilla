import { expect } from 'bun:test';

import { openBilling } from '@product/billing-harness/billing-actions';
import {
  checkoutTakesPayment,
  newestOpenCheckout,
  subscriptionsCharged,
} from '@product/billing-harness/billing-payment-facts';
import {
  goBackFromCheckout,
  openCheckout,
  payAtCheckoutUnconfirmed,
  trySubscribingAgain,
} from '@product/billing-harness/checkout-actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { recall, remember } from '@product/test-world-harness/spec-world';

const earlierCheckoutKey = (actor: Actor) =>
  `billing-earlier-checkout:${actor}`;

Given('{actor} has left checkout without paying', async (w, actor: Actor) => {
  await w.s.apply(openBilling, actor);
  await w.s.apply(openCheckout, actor);
  const accountId = await w.s.read(signedInAccountOf, actor);
  const checkout = await w.s.read(newestOpenCheckout, String(accountId));
  if (checkout === null) throw new Error(`${actor} has no open checkout`);
  remember(w, earlierCheckoutKey(actor), checkout);
  await w.s.apply(goBackFromCheckout, actor);
});

Given(
  '{actor} has paid at checkout and the payment provider has not yet confirmed it',
  async (w, actor: Actor) => {
    await w.s.apply(signInWithGoogle, actor);
    await w.s.apply(openBilling, actor);
    await w.s.apply(payAtCheckoutUnconfirmed, actor);
  }
);

When(
  '{actor} tries to subscribe to the offer again',
  async (w, actor: Actor) => {
    await w.s.apply(trySubscribingAgain, actor);
  }
);

Then(
  "{actor}'s earlier checkout can no longer take a payment",
  async (w, actor: Actor) => {
    const checkout = recall(w, earlierCheckoutKey(actor));
    if (typeof checkout !== 'string')
      throw new Error(`${actor}'s earlier checkout is not a checkout id`);
    expect(await w.s.read(checkoutTakesPayment, checkout)).toBe(false);
  }
);

Then(
  '{actor} is charged for only one subscription',
  async (w, actor: Actor) => {
    const accountId = await w.s.read(signedInAccountOf, actor);
    if (accountId === null) throw new Error(`${actor} is not signed in`);
    expect(await w.s.read(subscriptionsCharged, String(accountId))).toBe(1);
  }
);
