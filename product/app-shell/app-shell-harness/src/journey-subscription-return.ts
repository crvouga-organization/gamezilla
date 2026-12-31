import { expect } from 'bun:test';
import { assert } from '@platform/assert-shared/singleton';
import { openBilling } from '@product/billing-harness/billing-actions';
import {
  backOnBilling,
  dismissOfferWelcome,
  payOnCheckoutPage,
  pressBillingButton,
  STRIPE_PAGE as stripe,
} from '@product/billing-harness/billing-gestures';
import { paymentFacts } from '@product/billing-harness/billing-payment-facts';
import {
  currentPriceKey,
  type SubscriptionShown,
  serverSubscriptionRow,
  subscriptionEntitlement,
  subscriptionShown,
} from '@product/billing-harness/billing-reads';
import { returnFromPortal } from '@product/billing-harness/checkout-actions';
import { switchSubscriptionInterval } from '@product/billing-harness/portal-actions';
import {
  observeSubscription,
  providerEvent,
} from '@product/billing-harness/provider-scenarios';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { closeSpaceScreen } from '@product/spaces-harness/space-actions';
import { Handles as H } from '@product/test-ids-shared/handles';
import { sleepThroughTime } from '@product/test-world-harness/actions';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import {
  backToTabs,
  openSettings,
} from '@product/test-world-harness/shell-actions';
import { existing, original } from './journey-account';
import { createSpace, type Device, device, newSpace } from './journey-app';
import type { AppWorld, Path, Transition } from './journey-route';
import { via } from './journey-route';

const day = 86400000;
const monthly = 'subscription_monthly';
const annual = 'subscription_yearly';
export async function state(
  d: Device,
  status: string,
  where: (m: SubscriptionShown) => boolean = () => true
) {
  const m = await d.w.s.until((s) => subscriptionShown(s, d.id), {
    pred: (x) => x?.state === status && where(x),
    maxMs: 30000,
  });
  if (!m) throw new Error('Subscription is missing');
  return m;
}
export async function expectEntitlement(d: Device, expected: string) {
  await d.w.s.until((s) => subscriptionEntitlement(s, d.id), {
    pred: (x) => x === expected,
    maxMs: 15000,
  });
}
export function viewOffer(d: Device): Transition[] {
  return [
    via('Opens Settings', 'App: Settings', async () => {
      await d.w.s.apply(backToTabs, d.id);
      await d.w.s.apply(openSettings, d.id);
      await d.see(H.settingsBilling);
    }),
    via('Opens subscription offer', 'App: Billing', async () => {
      await d.hit(H.settingsBilling);
      await d.see(H.billingScreen);
    }),
  ];
}
export function checkout(d: Device): Transition[] {
  return [
    via(
      'Chooses a subscription with an account and an available provider',
      'Billing: Opening checkout',
      async () => {
        await expectEntitlement(d, 'none');
        await d.text(H.billingBenefits, SUBSCRIPTION_OFFER.product.name);
        await pressBillingButton(d.s, d.id, 'subscribe');
      }
    ),
    via('Provider opens checkout', 'Billing: At checkout', async () => {
      await d.see(stripe.checkoutCard);
      await d.see(stripe.checkoutPay);
    }),
    via('Provider confirms the seven-day trial', 'Billing: Trial', async () => {
      const now = d.s.harness.clock.now();
      await payOnCheckoutPage(d.s, d.id);
      await backOnBilling(d.s, d.id);
      const trial = await state(d, 'trialing');
      assert.positive(day, 'day duration in milliseconds must be positive');
      expect(Math.round(((trial.periodEndMs ?? 0) - now) / day)).toBe(7);
      await dismissOfferWelcome(d.s, d.id);
    }),
  ];
}
async function checkSubscription(d: Device, owner: string) {
  await d.w.s.apply(observeSubscription, owner, 'period_end');
  await state(d, 'active');
  await expectEntitlement(d, 'active');
}
async function switchBillingInterval(d: Device, priceKey: string) {
  await d.w.s.apply(switchSubscriptionInterval, d.id, priceKey);
  await d.w.s.until((s) => currentPriceKey(s, d.id, [monthly, annual]), {
    pred: (x) => x === priceKey,
    maxMs: 30000,
  });
}
function startAnnualSubscription(d: Device): Transition[] {
  const w = d.w;
  return [
    via(
      'SubscriptionEntitlementStarted',
      'Access: Subscription entitlement',
      async () => {
        await w.s.apply(openBilling, d.id);
        for (const step of checkout(d)) await step[2]();
        await checkSubscription(d, d.id);
        await switchBillingInterval(d, annual);
        await expectEntitlement(d, 'active');
        await w.s.apply(backToTabs, d.id);
      }
    ),
    ...viewOffer(d),
    via(
      'Current billing information shows an active subscription',
      'Billing: Active subscription',
      async () => {
        await state(d, 'active');
        expect(await currentPriceKey(d.s, d.id, [monthly, annual])).toBe(
          annual
        );
      }
    ),
  ];
}

export async function credit(w: AppWorld): Promise<Path> {
  const d = await device(w);
  let account = '';
  let due = 0;
  return {
    steps: [
      via('SignedIn', 'Identity: Account signed in', async () => {
        await w.s.apply(signInWithGoogle, d.id);
        account = (await signedInAccountOf(d.s, d.id)) ?? '';
        expect(account).toBeTruthy();
      }),
      ...startAnnualSubscription(d),
      via(
        'Switches from yearly to monthly and keeps unused subscription credit',
        'Billing: Subscription credit available',
        async () => {
          await switchBillingInterval(d, monthly);
          const m = await state(d, 'active', (v) => v.creditCents > 0);
          due = m.periodEndMs ?? 0;
          expect(due).toBeGreaterThan(d.s.harness.clock.now());
          expect((await paymentFacts(d.s, account)).credit).toBe(m.creditCents);
        }
      ),
      via(
        'Subscription credit covers renewal despite an expired card',
        'Billing: Active subscription',
        async () => {
          await w.s.apply(providerEvent, d.id, 'expire_card');
          const before = await paymentFacts(d.s, account);
          expect(before.expired).toBe(true);
          await w.s.apply(observeSubscription, d.id, 'period_end');
          const m = await state(d, 'active', (v) => (v.periodEndMs ?? 0) > due);
          const after = await paymentFacts(d.s, account);
          expect(after.credit).toBeLessThan(before.credit);
          expect(m.creditCents).toBe(after.credit);
        }
      ),
    ],
    ends: {
      'Access: Subscription entitlement': () => expectEntitlement(d, 'active'),
      'Billing: Active subscription': async () => {
        const m = await state(d, 'active');
        expect(m.periodEndMs).toBeGreaterThan(due);
      },
    },
  };
}
export async function freeHosting(w: AppWorld): Promise<Path> {
  const { steps, d, signed, account } = await existing(w);
  const hosted = new Set<string>();
  const checkLobby = async () => {
    await d.see(H.spaceStart);
    for (const id of hosted) await d.see(H.spaceLobbyCard(id));
    await d.hidden(H.spacesHostingLimit);
    await d.hidden(H.billingScreen);
  };
  const minimize = () =>
    via('Opens Spaces', 'App: Spaces', async () => {
      const id = (await w.journey.spaceLink()).split('/')[2];
      if (!id) throw new Error('Missing hosted space identifier');
      expect(hosted.has(id)).toBe(false);
      hosted.add(id);
      await w.s.apply(closeSpaceScreen, d.id);
      await checkLobby();
    });
  return {
    steps: [
      ...steps,
      ...newSpace(d),
      minimize(),
      ...createSpace(d),
      minimize(),
      ...viewOffer(d),
      ...checkout(d),
      via(
        'SubscriptionEntitlementStarted',
        ['Access: Subscription entitlement', 'Billing: Trial'],
        async () => {
          await expectEntitlement(d, 'active');
          await state(d, 'trialing');
          await w.s.apply(backToTabs, d.id);
        }
      ),
      via('Opens Spaces', 'App: Spaces', async () => {
        await d.tab(H.tabSpaces);
        await d.see(H.spaceStart);
      }),
    ],
    ends: {
      'Identity: Account signed in': signed,
      'Access: Subscription entitlement': async () => {
        expect((await serverSubscriptionRow(d.s, account))?.status).toBe(
          'trialing'
        );
      },
      'Spaces: Lobby': async () => {
        expect(hosted.size).toBe(2);
        await checkLobby();
      },
    },
  };
}
function enterBillingPortal(d: Device): Transition[] {
  return [
    via(
      'Trial ends with successful payment',
      'Billing: Active subscription',
      async () => {
        await checkSubscription(d, original);
      }
    ),
    via(
      'Opens subscription management',
      'Billing: Opening the portal',
      async () => {
        await pressBillingButton(d.s, d.id, 'manage');
      }
    ),
    via('Provider opens the portal', 'Billing: At the portal', async () => {
      await d.see(stripe.portalReturn);
      await d.see(stripe.portalCancelSubscription);
    }),
  ];
}

function loseAccessAfterGrace(
  d: Device,
  account: string,
  periodEnd: () => number
): Transition[] {
  const w = d.w;
  return [
    via(
      'The paid period ends',
      'Billing: Ended subscription in grace',
      async () => {
        await w.s.apply(observeSubscription, original, 'period_end');
        await state(d, 'ended');
        await sleepThroughTime(
          d.s,
          periodEnd() - d.s.harness.clock.now() - 1000
        );
        await w.s.advanceTime(2000);
        expect((await serverSubscriptionRow(d.s, account))?.status).toBe(
          'ended'
        );
        await revisit(d, account);
        await expectEntitlement(d, 'active');
      }
    ),
    via(
      'Grace expires after the deadline',
      'Billing: No subscription entitlement',
      async () => {
        const remaining = periodEnd() + 7 * day - d.s.harness.clock.now();
        expect(remaining).toBeGreaterThan(1);
        await sleepThroughTime(d.s, remaining - 60000);
        await w.s.advanceTime(1000);
        await expectEntitlement(d, 'active');
        await w.s.advanceTime(61000);
        await revisit(d, account);
        await expectEntitlement(d, 'none');
      }
    ),
  ];
}

export async function cancel(w: AppWorld): Promise<Path> {
  const { steps, d, account } = await existing(w);
  let end = 0;
  return {
    steps: [
      ...steps,
      ...viewOffer(d),
      ...checkout(d),
      ...enterBillingPortal(d),
      via(
        'Provider schedules cancellation at period end',
        'Billing: Scheduled cancellation',
        async () => {
          await d.hit(stripe.portalCancelSubscription);
          const reason = SUBSCRIPTION_OFFER.portal.cancellationReasons[0];
          if (reason) await d.hit(stripe.portalCancelReason(reason));
          await d.hit(stripe.portalCancelConfirm);
          await d.see(stripe.portalNotice);
          await w.s.apply(returnFromPortal, d.id);
          const m = await state(d, 'canceling');
          end = m.periodEndMs ?? 0;
          expect(end).toBeGreaterThan(d.s.harness.clock.now());
          await expectEntitlement(d, 'active');
        }
      ),
      ...loseAccessAfterGrace(d, account, () => end),
    ],
    ends: {
      'Billing: No subscription entitlement': async () => {
        expect(d.s.harness.clock.now()).toBeGreaterThan(end + 7 * day);
        await expectEntitlement(d, 'none');
      },
    },
  };
}

async function revisit(d: Device, account: string) {
  if ((await signedInAccountOf(d.s, d.id)) !== account) {
    await d.w.s.apply(backToTabs, d.id);
    await d.w.s.apply(signInWithGoogleAsAccount, d.id, original);
    await d.w.s.apply(openBilling, d.id);
  }
  expect(await signedInAccountOf(d.s, d.id)).toBe(account);
}
