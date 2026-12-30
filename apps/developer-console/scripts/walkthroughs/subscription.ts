import { expect } from '@playwright/test';
import { expectOfferPrices } from '@product/app-shell-harness/billing-gestures';
import {
  enterTestPaymentMethod,
  STRIPE_PAGE as stripe,
} from '@product/billing-harness/billing-gestures';
import { localSubscriber } from '@product/billing-harness/billing-provider-driver';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import { chooseGlobalMenuItem } from '@product/test-world-harness/driver-gestures';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { hostTwoSpaces } from './actions/access';
import { authenticate, open } from './actions/people';
import { deletion } from './continuity';

export const expectEntitlement = (player: Player, value: 'active' | 'none') =>
  player.attribute(H.subscriptionEntitlement, 'data-entitlement', value);

export function subscription([
  id,
  title,
  description,
  states,
  sources,
  perform,
]: [string, string, string, string[], string[], Plan['perform']]): Plan {
  return {
    spec: journey({
      id,
      title,
      description,
      states,
      features: [
        'account',
        'billing',
        ...(id === 'subscription-spaces' ? ['spaces'] : []),
      ],
      roles: [id === 'guest-pricing' ? 'Guest' : 'Subscriber'],
      routes: [
        '/more/account',
        '/sso-callback',
        '/more/settings',
        '/more/billing',
        ...(id === 'subscription-spaces' ? spaceRoutes : []),
      ],
      sources: [
        ...sources.map((s) => 'billing/' + s),
        ...(id === 'subscription-spaces' ? ['spaces/space-theme'] : []),
      ],
    }),
    perform,
  };
}
async function pricing(d: Director, guest = false) {
  await (guest ? open(d) : authenticate(d));
  return reviewOffer(d, guest);
}
async function reviewOffer(d: Director, guest = false) {
  const a = d.actor('A');
  await d.step(
    ['settings', 'Subscription', 'A'],
    'Open Settings',
    'Billing is available for this account',
    async () => {
      await chooseGlobalMenuItem(a.ui, H.globalMenuSettings, 20000);
      await a.see(H.settingsBilling);
      await a.ui.get(H.settingsBilling).wait('enabled');
    }
  );
  await d.step(
    ['pricing', 'Subscription', 'A'],
    'Compare billing intervals',
    'The optional subscription shows both prices, the trial and free play without ads',
    async () => {
      await a.loc(H.settingsBilling).press('Enter');
      await a.see(H.billingPricing);
      await expectOfferPrices(a.ui);
      await a.see(H.billingPricing, '7-day free trial');
      await expectEntitlement(a, 'none');
      await a.see(guest ? H.billingUnlock : H.billingSubscribe);
    }
  );
  return a;
}
async function provider(d: Director, a: Player, id: string, expected: string) {
  await a.hit(id);
  await a.page.waitForURL((u) => u.origin === d.stack.billing);
  await a.see(expected);
}
export async function checkout(d: Director) {
  return subscribe(d, await pricing(d));
}
export async function subscribe(d: Director, a: Player) {
  await d.step(
    ['checkout', 'Subscription', 'A'],
    'Start the free trial',
    'The local checkout asks for payment details',
    async () => {
      await provider(d, a, H.billingSubscribe, stripe.checkout);
      await a.see(stripe.checkoutCard);
      await a.see(stripe.checkoutCancel);
    }
  );
  await d.step(
    ['subscribe', 'Subscription', 'A'],
    'Complete checkout using the local test card',
    'The subscription starts and the welcome screen appears',
    async () => {
      expect(new URL(a.page.url()).origin).toBe(d.stack.billing);
      await enterTestPaymentMethod(a.ui);
      await a.hit(stripe.checkoutPay);
      await a.page.waitForURL((u) => u.origin === d.stack.web);
      await a.see(H.billingOfferWelcomeContinue);
    }
  );
  await d.step(
    ['trial', 'Subscription', 'A'],
    'Continue to the subscription',
    'The trial activates the entitlement and opens portal access',
    async () => {
      await a.hit(H.billingOfferWelcomeContinue);
      await expectEntitlement(a, 'active');
      await a.attribute(H.billingStatus, 'data-state', 'trialing');
      await a.see(H.billingManage);
      await a.absent(H.billingSubscribe);
    }
  );
  return a;
}
async function portal(d: Director, a: Player, key = 'portal') {
  await d.step(
    [key, 'Portal', 'A'],
    'Manage this subscription',
    'The local portal offers billing interval changes and cancellation',
    async () => {
      await provider(d, a, H.billingManage, stripe.portalCancelSubscription);
      await a.see(stripe.portalChangeInterval);
    }
  );
}
async function cancel(d: Director) {
  const a = await checkout(d);
  await portal(d, a);
  await d.step(
    ['confirm', 'Portal', 'A'],
    'Ask to cancel renewal',
    'The provider asks for confirmation',
    async () => {
      await a.hit(stripe.portalCancelSubscription);
      const reason = a.page
        .locator('[data-testid^="stripe-mock-portal-reason-"]:visible')
        .first();
      if (await reason.isVisible()) await reason.click();
      await a.see(stripe.portalCancelConfirm);
    }
  );
  await d.step(
    ['cancel', 'Portal', 'A'],
    'Confirm cancellation',
    'The provider acknowledges the change and allows renewal',
    async () => {
      await a.hit(stripe.portalCancelConfirm);
      await a.see(stripe.portalNotice);
      await a.see(stripe.portalRenew);
    }
  );
  await d.step(
    ['return', 'Subscription', 'A'],
    'Return without feedback',
    'Renewal is off but the subscriber keeps offer benefits',
    async () => {
      await a.hit(stripe.portalReturn);
      await a.attribute(H.billingStatus, 'data-state', 'canceling');
      await expectEntitlement(a, 'active');
      await a.see('billing-cancellation-feedback');
    }
  );
}
async function guest(d: Director) {
  const a = await pricing(d, true);
  await d.step(
    ['gate', 'Subscription', 'A'],
    'Choose the sign-in option',
    'The guest sees sign-in choices and cannot start checkout directly',
    async () => {
      await a.absent(H.billingSubscribe);
      await a.hit(H.billingUnlock);
      await a.see(H.authMethodGoogle);
      await a.see(H.authMethodApple);
    }
  );
}
export const subscriptionWalkthroughs: Plan[] = [
  {
    spec: journey({
      id: 'guest-spaces',
      title: 'Host two spaces as a guest',
      description:
        'Start a second space for free and find both spaces in the lobby without signing in.',
      features: ['spaces'],
      roles: ['Guest host'],
      routes: spaceRoutes,
      states: ['retained space', 'second space', 'both in lobby'],
      sources: ['spaces/space-host-limit', 'spaces/space-guest-host'],
    }),
    async perform(d) {
      await hostTwoSpaces(d);
    },
  },
  subscription([
    'guest-pricing',
    'Guest subscription gate',
    'Review prices before signing in and inspect the guest restriction.',
    ['guest', 'sign-in required'],
    ['billing-access-per-person'],
    guest,
  ]),
  subscription([
    'cancel-trial',
    'Start a trial and stop renewal',
    'Complete local Stripe checkout, cancel renewal, and return with offer benefits intact.',
    [
      'no subscription',
      'checkout',
      'trial',
      'portal',
      'confirmation',
      'canceling',
      'feedback',
    ],
    [
      'subscribe',
      'open-provider-pages',
      'free-trial',
      'billing-portal',
      'subscription-cancellation',
      'cancellation-feedback',
    ],
    cancel,
  ]),
];
async function changeBillingInterval(d: Director) {
  const a = await checkout(d);
  await interval(d, a, 'yearly');
}
async function interval(d: Director, a: Player, target: 'yearly' | 'monthly') {
  const second = target === 'monthly';
  await portal(d, a, second ? 'revisit' : 'portal');
  await d.step(
    [target, 'Portal', 'A'],
    'Choose the ' + target + ' option',
    'The local provider asks for confirmation before changing the interval',
    async () => {
      await a.hit(
        stripe.portalChangeInterval,
        stripe.portalPriceOption('subscription_' + target),
        stripe.portalContinue
      );
      await a.see(stripe.portalConfirmUpdate);
    }
  );
  await d.step(
    [second ? 'switch-back' : 'confirm', 'Portal', 'A'],
    'Confirm the new interval',
    'The provider acknowledges the change',
    async () => {
      await a.hit(stripe.portalConfirmUpdate);
      await a.see(stripe.portalNotice);
      await a.see(stripe.portalReturn);
    }
  );
  await d.step(
    [second ? 'balance' : 'return', 'Subscription', 'A'],
    'Return to billing',
    'The subscriber keeps their benefits and can still manage the subscription',
    async () => {
      await a.hit(stripe.portalReturn);
      await expectEntitlement(a, 'active');
      await a.see(H.billingManage);
    }
  );
}
async function freeHosting(d: Director) {
  const spaces = await hostTwoSpaces(d, authenticate);
  const a = await reviewOffer(d);
  await subscribe(d, a);
  await d.step(
    ['retained', 'Hosting', 'A'],
    'Return to Spaces after the optional trial starts',
    'The same two spaces are still listed',
    async () => {
      await a.goto('/');
      for (const id of spaces) await a.see(H.spaceLobbyCard(id));
      await a.absent(H.spacesHostingLimit);
    }
  );
  await d.step(
    ['theme', 'Hosting', 'A'],
    'Choose Twilight in the first space’s settings',
    'The host can apply Twilight and see it on the space home',
    async () => {
      const first = spaces[0];
      if (!first) throw new Error('The first space is missing');
      await a.hit(H.spaceLobbyCard(first), H.spaceSettings);
      await a.page.getByRole('tab', { name: 'Theme' }).click();
      await a.page.getByRole('radio', { name: 'Twilight' }).click();
      await a.page.getByRole('button', { name: 'Apply to space' }).click();
      await a.hit(H.spaceMembersClose);
      await a.see(H.spaceHomeTheme('twilight'));
    }
  );
}
subscriptionWalkthroughs.push(
  subscription([
    'change-billing-interval',
    'Change billing interval',
    'Change to annual billing in the local provider during the trial. Post-trial renewal is a separate case.',
    ['monthly', 'confirmation', 'annual'],
    ['subscription-interval-switch'],
    changeBillingInterval,
  ]),
  subscription([
    'subscription-spaces',
    'Host two spaces before starting a subscription',
    'Host both spaces for free, choose a trial through Settings and return to the same two spaces.',
    [
      'two free spaces',
      'pricing',
      'checkout',
      'trial',
      'retained spaces',
      'theme',
    ],
    ['subscription-offer-details', 'free-trial'],
    freeHosting,
  ])
);

type Provider = Awaited<ReturnType<typeof localSubscriber>>;
async function providerState(a: Player, provider: Provider, state: string) {
  await a.verify('Local subscription is ' + state, async () => {
    await expect.poll(provider.status, { timeout: 20000 }).toBe(state);
    return state;
  });
}
async function checkEntitlement(a: Player, state: string) {
  await expect(a.loc(H.billingStatus)).toHaveAttribute('data-state', state, {
    timeout: 30000,
  });
  await a.attribute(H.billingStatus, 'data-state', state);
  await expectEntitlement(a, 'active');
}
export async function activateTrial(d: Director, a: Player) {
  const billing = await localSubscriber(d.stack.billing);
  await d.step(
    ['renew', 'Subscription', 'A'],
    'End the trial at the local provider',
    'The first successful charge activates the subscription',
    async () => {
      await billing.endTrial();
      await providerState(a, billing, 'active');
      await checkEntitlement(a, 'active');
    }
  );
  return { a, billing };
}
export async function activate(d: Director) {
  return activateTrial(d, await checkout(d));
}
async function credit(d: Director) {
  const { a } = await activate(d);
  await interval(d, a, 'yearly');
  await interval(d, a, 'monthly');
  await d.step(
    ['credit', 'Subscription', 'A'],
    'Review the remaining balance',
    'The active monthly option lists a positive subscription credit',
    async () => {
      await checkEntitlement(a, 'active');
      await a.see(H.billingCredit, 'Subscription credit');
      await expect(a.loc(H.billingCredit)).toHaveAttribute(
        'data-credit-cents',
        /^[1-9]\d*$/
      );
    }
  );
}
async function renewal(d: Director) {
  const { a, billing } = await activate(d);
  await d.step(
    ['refund', 'Subscription', 'A'],
    'Refund the captured payment and cancel through the simulator',
    'Refunded access ends and the subscriber can subscribe again',
    async () => {
      await billing.refund();
      await providerState(a, billing, 'canceled');
      await expectEntitlement(a, 'none');
      await a.attribute(H.billingStatus, 'data-state', 'ended');
      await a.see(H.billingSubscribe);
    }
  );
}
async function failedRenewal(d: Director, expired: boolean) {
  const a = await checkout(d);
  const billing = await localSubscriber(d.stack.billing);
  await d.step(
    ['decline', 'Renewal', 'A'],
    expired
      ? 'Renew with an expired test card'
      : 'Renew with a declining test card',
    'The provider shows an unpaid invoice and the subscriber retains access during grace',
    async () => {
      await billing.endTrial(expired ? 'expired' : 'chargeCustomerFail');
      await providerState(a, billing, 'past_due');
      await checkEntitlement(a, 'delinquent');
    }
  );
  await d.step(
    ['grace', 'Offline access', 'A'],
    'Disconnect the subscriber during grace',
    'The entitlement survives a failed payment during grace',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await checkEntitlement(a, 'delinquent');
    }
  );
  await d.step(
    ['recover', 'Renewal', 'A'],
    'Reconnect, replace the simulator card and settle the invoice',
    'Recovery restores an active subscription',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await billing.recover();
      await providerState(a, billing, 'active');
      await checkEntitlement(a, 'active');
    }
  );
}
async function withdrawn(d: Director) {
  const a = await checkout(d);
  const billing = await localSubscriber(d.stack.billing);
  await deletion(d);
  await d.step(
    ['closed', 'Subscription', 'A'],
    'Check the deletion receipt and simulator',
    'The former subscriber has no renewal at the provider',
    async () => {
      await providerState(a, billing, 'canceled');
      await a.see('privacy-deletion-outcome');
    }
  );
}
subscriptionWalkthroughs.push(
  subscription([
    'subscription-credit',
    'Keep credit when switching back',
    'Switch a paid subscription to yearly and then to monthly in the portal.',
    ['active', 'yearly', 'monthly', 'credit'],
    ['subscription-credit'],
    credit,
  ]),
  subscription([
    'trial-refund',
    'Activate a subscription and refund the charge',
    'Check the entitlement when the trial ends and after a refund.',
    ['trial', 'active', 'refunded', 'ended'],
    ['subscription-renewal', 'refunds'],
    renewal,
  ]),
  subscription([
    'payment-grace',
    'Keep access after a declined payment',
    'Observe grace while offline and recover the failed renewal.',
    ['trial', 'delinquent', 'offline entitlement', 'active'],
    ['billing-offline-grace', 'payment-failures'],
    (d) => failedRenewal(d, false),
  ]),
  subscription([
    'expired-payment',
    'An expired card at renewal',
    'Simulate an expired test card, then replace it and pay the invoice.',
    ['trial', 'expired', 'delinquent', 'active'],
    ['expired-card'],
    (d) => failedRenewal(d, true),
  ]),
  subscription([
    'subscription-deletion',
    'End renewal on account deletion',
    'Inspect the local provider after the subscriber confirms deletion.',
    ['trial', 'deleted', 'canceled'],
    ['deleted-account-payments'],
    withdrawn,
  ])
);
