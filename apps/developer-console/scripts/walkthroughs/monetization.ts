import { expectOfferPrices } from '@product/app-shell-harness/billing-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import { openGlobalMenu } from '@product/test-world-harness/driver-gestures';
import type { Director } from '@product/walkthrough-harness/director';
import { authenticate } from './actions/people';
import {
  activateTrial,
  expectEntitlement,
  subscribe,
  subscription,
} from './subscription';
import { verifyFreePlay } from './usage-limits';

async function selectAndActivatePlan(d: Director): Promise<void> {
  await authenticate(d);
  const a = d.actor('A');
  await verifyFreePlay(d, 'usage-free');
  await d.step(
    ['menu', 'Subscription', 'A'],
    'Open the subscription from the account menu',
    'Billing opens directly with prices, monthly terms and tax disclosure',
    async () => {
      await openGlobalMenu(a.ui, H.globalMenuOffer, 20000);
      await a.hit(H.globalMenuOffer);
      await a.see(H.billingPricing);
      await expectOfferPrices(a.ui);
      await expectEntitlement(a, 'none');
      await a.see(H.billingPricing, 'Applicable tax is extra.');
      await a.see(H.billingSubscribeTerms, 'per month');
      await a.see(H.billingSubscribe);
    }
  );
  await d.step(
    ['interval', 'Subscription', 'A'],
    'Switch between monthly and yearly billing before checkout',
    'The subscribe terms update with the selected billing interval',
    async () => {
      await a.hit(H.billingPrice('subscription_yearly'));
      await a.see(H.billingSubscribeTerms, 'per year');
      await a.hit(H.billingPrice('subscription_monthly'));
      await a.see(H.billingSubscribeTerms, 'per month');
      await a.hit(H.billingPrice('subscription_yearly'));
      await a.see(H.billingSubscribeTerms, 'per year');
    }
  );
  await subscribe(d, a);
  await activateTrial(d, a);
  await verifyFreePlay(d, 'usage-subscriber');
}

export const offerWalkthroughs = [
  subscription([
    'subscription-pricing',
    'Check free play before and after starting a subscription',
    'Check unlimited access, compare monthly and yearly prices with tax disclosure, complete checkout and verify play stays unlimited.',
    [
      'usage-free',
      'menu',
      'no subscription',
      'yearly',
      'checkout',
      'trial',
      'active',
      'usage-subscriber',
    ],
    ['subscribe', 'open-provider-pages', 'free-trial', 'subscription-renewal'],
    selectAndActivatePlan,
  ]),
];
