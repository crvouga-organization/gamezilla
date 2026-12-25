import { expect } from '@playwright/test';
import { expectPlusPrices } from '@product/app-shell-harness/billing-gestures';
import { spaceLinkFromLocation } from '@product/app-shell-harness/journey-types';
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
import { authenticate, open } from './actions/people';
import { hosting } from './actions/variants';
import { deletion } from './continuity';

export function membership([id, title, description, states, sources, perform]: [
  string,
  string,
  string,
  string[],
  string[],
  Plan['perform'],
]): Plan {
  return {
    spec: journey({
      id,
      title,
      description,
      states,
      features: [
        'account',
        'billing',
        ...(id === 'plus-spaces' ? ['spaces'] : []),
      ],
      roles: [id === 'guest-pricing' ? 'Guest' : 'Subscriber'],
      routes: [
        '/more/account',
        '/sso-callback',
        '/more/settings',
        '/more/billing',
        ...(id === 'plus-spaces' ? spaceRoutes : []),
      ],
      sources: sources.map((s) => 'billing/' + s),
    }),
    perform,
  };
}
async function pricing(d: Director, guest = false) {
  if (guest) await open(d);
  else await authenticate(d);
  const a = d.actor('A');
  await d.step(
    ['settings', 'Membership', 'A'],
    'Open Settings',
    'Billing is available for this account',
    async () => {
      await chooseGlobalMenuItem(a.ui, H.globalMenuSettings, 20000);
      await a.see(H.settingsBilling, 'Plan and subscription');
      await a.ui.get(H.settingsBilling).wait('enabled');
    }
  );
  await d.step(
    ['pricing', 'Membership', 'A'],
    'Compare plans',
    'Free access and both Plus prices appear',
    async () => {
      await a.loc(H.settingsBilling).press('Enter');
      await a.see(H.billingPricing);
      await expectPlusPrices(a.ui);
      await a.attribute(H.billingTier, 'data-tier', 'free');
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
    ['checkout', 'Membership', 'A'],
    'Start the free trial',
    'The local checkout asks for payment details',
    async () => {
      await provider(d, a, H.billingSubscribe, stripe.checkout);
      await a.see(stripe.checkoutCard);
      await a.see(stripe.checkoutCancel);
    }
  );
  await d.step(
    ['subscribe', 'Membership', 'A'],
    'Complete checkout using the local test card',
    'Plus is active and the welcome screen appears',
    async () => {
      expect(new URL(a.page.url()).origin).toBe(d.stack.billing);
      await enterTestPaymentMethod(a.ui);
      await a.hit(stripe.checkoutPay);
      await a.page.waitForURL((u) => u.origin === d.stack.web);
      await a.see(H.billingPlusWelcomeContinue);
    }
  );
  await d.step(
    ['trial', 'Membership', 'A'],
    'Continue to the plan',
    'The subscriber has paid access during the trial and can open the portal',
    async () => {
      await a.hit(H.billingPlusWelcomeContinue);
      await a.attribute(H.billingTier, 'data-tier', 'paid');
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
    'The local portal offers plan changes and cancellation',
    async () => {
      await provider(d, a, H.billingManage, stripe.portalCancelPlan);
      await a.see(stripe.portalUpdatePlan);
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
      await a.hit(stripe.portalCancelPlan);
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
    ['return', 'Membership', 'A'],
    'Return without sending product feedback',
    'Renewal is off but the subscriber still has Plus access',
    async () => {
      await a.hit(stripe.portalReturn);
      await a.attribute(H.billingStatus, 'data-state', 'canceling');
      await a.attribute(H.billingTier, 'data-tier', 'paid');
      await a.see('billing-cancellation-feedback');
    }
  );
}
async function guest(d: Director) {
  const a = await pricing(d, true);
  await d.step(
    ['gate', 'Membership', 'A'],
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
export const membershipPlans = [
  membership([
    'guest-pricing',
    'Guest subscription gate',
    'Review prices before signing in and inspect the guest restriction.',
    ['free', 'sign-in required'],
    ['billing-access-per-person'],
    guest,
  ]),
  membership([
    'cancel-trial',
    'Start a trial and stop renewal',
    'Complete local Stripe checkout, cancel renewal, and return with Plus access intact.',
    [
      'free',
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
      'membership-cancellation',
      'cancellation-feedback',
    ],
    cancel,
  ]),
];
async function changePlan(d: Director) {
  const a = await checkout(d);
  await interval(d, a, 'yearly');
}
async function interval(d: Director, a: Player, target: 'yearly' | 'monthly') {
  const second = target === 'monthly';
  await portal(d, a, second ? 'revisit' : 'portal');
  await d.step(
    [target, 'Portal', 'A'],
    'Choose the ' + target + ' plan',
    'The local provider asks for confirmation before changing the interval',
    async () => {
      await a.hit(
        stripe.portalUpdatePlan,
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
    [second ? 'balance' : 'return', 'Membership', 'A'],
    'Return to billing',
    'The member has Plus access and can still manage the subscription',
    async () => {
      await a.hit(stripe.portalReturn);
      await a.attribute(H.billingTier, 'data-tier', 'paid');
      await a.see(H.billingManage);
    }
  );
}
const spaceId = (a: Player) => {
  const id = spaceLinkFromLocation(a.page.url()).split('/')[2];
  if (!id) throw Error('Missing hosted space');
  return id;
};
async function unlockSpace(d: Director) {
  await hosting(d, 'A', authenticate);
  const a = d.actor('A');
  const original = spaceId(a);
  await d.step(
    ['limit', 'Hosting', 'A'],
    'Try to host a second space on the free plan',
    'The first space stays available and a limit notice offers Plus',
    async () => {
      await a.hit(H.spaceClose);
      await a.see(H.spaceLobbyCard(original));
      await a.hit(H.spaceStart);
      await a.see(H.spacesHostingLimit, 'Plus');
    }
  );
  await d.step(
    ['offer', 'Membership', 'A'],
    'Open the upgrade from the limit notice',
    'The offer leads straight to the free trial',
    async () => {
      await a.hit(H.spacesHostingLimit + '-action');
      await a.see(H.billingPricing);
      await a.see(H.billingSubscribe);
    }
  );
  await subscribe(d, a);
  await d.step(
    ['second', 'Hosting', 'A'],
    'Return to Spaces and create another space',
    'A second space opens without a limit notice',
    async () => {
      await a.goto('/');
      await a.see(H.spaceLobbyCard(original));
      await a.hit(H.spaceStart);
      await a.see(H.spaceStop);
      await a.see(H.gameMenu('chess'));
      expect(spaceId(a)).not.toBe(original);
      await a.absent(H.spacesHostingLimit);
    }
  );
  const second = spaceId(a);
  await d.step(
    ['both', 'Hosting', 'A'],
    'Inspect the lobby',
    'Both space identifiers are present on the subscriber’s account',
    async () => {
      await a.hit(H.spaceClose);
      await a.see(H.spaceLobbyCard(original));
      await a.see(H.spaceLobbyCard(second));
    }
  );
}
membershipPlans.push(
  membership([
    'switch-plan',
    'Change billing interval',
    'Change to annual billing in the local provider during the trial. Post-trial renewal is a separate case.',
    ['monthly', 'confirmation', 'annual'],
    ['membership-interval-switch'],
    changePlan,
  ]),
  membership([
    'plus-spaces',
    'Open a second space',
    'Start a trial from the hosting limit and check the original space alongside the new one.',
    ['limit', 'checkout', 'trial', 'two spaces'],
    ['free-trial'],
    unlockSpace,
  ])
);

type Provider = Awaited<ReturnType<typeof localSubscriber>>;
async function providerState(a: Player, provider: Provider, state: string) {
  await a.verify('Local subscription is ' + state, async () => {
    await expect.poll(provider.status, { timeout: 20000 }).toBe(state);
    return state;
  });
}
async function paid(a: Player, state: string) {
  await expect(a.loc(H.billingStatus)).toHaveAttribute('data-state', state, {
    timeout: 30000,
  });
  await a.attribute(H.billingStatus, 'data-state', state);
  await a.attribute(H.billingTier, 'data-tier', 'paid');
}
export async function activateTrial(d: Director, a: Player) {
  const billing = await localSubscriber(d.stack.billing);
  await d.step(
    ['renew', 'Membership', 'A'],
    'End the trial at the local provider',
    'The first successful charge activates Plus',
    async () => {
      await billing.endTrial();
      await providerState(a, billing, 'active');
      await paid(a, 'active');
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
    ['credit', 'Membership', 'A'],
    'Review the remaining balance',
    'The active monthly plan lists a positive Plus credit',
    async () => {
      await paid(a, 'active');
      await a.see(H.billingCredit, 'Plus credit');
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
    ['refund', 'Membership', 'A'],
    'Refund the captured payment and cancel through the simulator',
    'Refunded access ends and the member can subscribe again',
    async () => {
      await billing.refund();
      await providerState(a, billing, 'canceled');
      await a.attribute(H.billingTier, 'data-tier', 'free');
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
    'The provider shows an unpaid invoice and the member retains access during grace',
    async () => {
      await billing.endTrial(expired ? 'expired' : 'chargeCustomerFail');
      await providerState(a, billing, 'past_due');
      await paid(a, 'delinquent');
    }
  );
  await d.step(
    ['grace', 'Offline access', 'A'],
    'Disconnect the member during grace',
    'The offline member retains paid access despite the failed payment',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await paid(a, 'delinquent');
    }
  );
  await d.step(
    ['recover', 'Renewal', 'A'],
    'Reconnect, replace the simulator card and settle the invoice',
    'Recovery restores an active membership',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await billing.recover();
      await providerState(a, billing, 'active');
      await paid(a, 'active');
    }
  );
}
async function withdrawn(d: Director) {
  const a = await checkout(d);
  const billing = await localSubscriber(d.stack.billing);
  await deletion(d);
  await d.step(
    ['closed', 'Membership', 'A'],
    'Check the deletion receipt and simulator',
    'The former subscriber has no renewal at the provider',
    async () => {
      await providerState(a, billing, 'canceled');
      await a.see('privacy-deletion-outcome');
    }
  );
}
membershipPlans.push(
  membership([
    'plus-credit',
    'Keep credit when switching back',
    'Switch a paid membership to yearly and then to monthly in the portal.',
    ['active', 'yearly', 'monthly', 'credit'],
    ['plus-credit'],
    credit,
  ]),
  membership([
    'trial-refund',
    'Activate Plus and refund the charge',
    'End the trial, verify paid access and follow a simulated refund back to free access.',
    ['trial', 'active', 'refunded', 'ended'],
    ['membership-renewal', 'refunds'],
    renewal,
  ]),
  membership([
    'payment-grace',
    'Keep access after a declined payment',
    'Observe grace while offline and recover the failed renewal.',
    ['trial', 'delinquent', 'paid offline', 'active'],
    ['billing-offline-grace', 'payment-failures'],
    (d) => failedRenewal(d, false),
  ]),
  membership([
    'expired-payment',
    'An expired card at renewal',
    'Simulate an expired test card, then replace it and pay the invoice.',
    ['trial', 'expired', 'delinquent', 'active'],
    ['expired-card'],
    (d) => failedRenewal(d, true),
  ]),
  membership([
    'subscription-deletion',
    'End renewal on account deletion',
    'Inspect the local provider after the subscriber confirms deletion.',
    ['trial', 'deleted', 'canceled'],
    ['deleted-account-payments'],
    withdrawn,
  ])
);
