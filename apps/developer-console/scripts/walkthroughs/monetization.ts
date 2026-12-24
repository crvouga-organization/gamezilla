import { expect } from '@playwright/test';
import { expectPlusPrices } from '@product/app-shell-harness/billing-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import { openGlobalMenu } from '@product/test-world-harness/driver-gestures';
import type { Director } from '@product/walkthrough-harness/director';
import { authenticate } from './actions/people';
import { activateTrial, membership, subscribe } from './membership';

async function openMenuItem(d: Director, label: string): Promise<void> {
  const a = d.actor('A');
  await openGlobalMenu(a.ui, H.globalMenuSettings, 20000);
  const item = a.page.getByRole('menuitem', { name: label });
  await expect(item).toBeVisible({ timeout: 20000 });
  await item.click();
}

async function verifyUsageFree(d: Director): Promise<void> {
  const a = d.actor('A');
  await d.step(
    ['usage-free', 'Membership', 'A'],
    'Open Usage from the global account menu on the free plan',
    'The central Usage screen shows daily allowances, reset time and upgrade path',
    async () => {
      await openMenuItem(d, 'Usage');
      await expect(
        a.page.getByRole('heading', { name: 'Usage', exact: true })
      ).toBeVisible({ timeout: 20000 });
      await a.see('usage-matched-games', 'Matched games');
      await a.see('usage-rated-puzzles', 'Rated puzzles');
      await a.see('usage-hosted-spaces', 'Hosted spaces');
      await expect(a.page.getByText(/midnight UTC/i).first()).toBeVisible();
    }
  );
}

async function verifyUsagePlus(d: Director): Promise<void> {
  const a = d.actor('A');
  await d.step(
    ['usage-plus', 'Membership', 'A'],
    'Open Usage again as a Plus member',
    'All daily limits show Unlimited and no ad recharge prompt appears',
    async () => {
      await openMenuItem(d, 'Usage');
      await expect(
        a.page.getByRole('heading', { name: 'Usage', exact: true })
      ).toBeVisible({ timeout: 20000 });
      await a.see('usage-matched-games', 'Unlimited');
      await a.see('usage-hosted-spaces', 'Unlimited');
      await expect(
        a.page.getByRole('button', { name: /Watch an ad/i })
      ).toHaveCount(0);
    }
  );
}

async function selectAndActivatePlan(d: Director): Promise<void> {
  await authenticate(d);
  const a = d.actor('A');
  await verifyUsageFree(d);
  await d.step(
    ['menu', 'Membership', 'A'],
    'Open Billing from the global account menu',
    'Billing opens directly with prices, monthly terms and tax disclosure',
    async () => {
      await openMenuItem(d, 'Billing');
      await a.see(H.billingPricing);
      await expectPlusPrices(a.ui);
      await a.attribute(H.billingTier, 'data-tier', 'free');
      await a.see(H.billingPricing, 'Plus applicable tax.');
      await a.see(H.billingSubscribeTerms, 'per month');
      await a.see(H.billingSubscribe);
    }
  );
  await d.step(
    ['interval', 'Membership', 'A'],
    'Switch between Monthly and Yearly plans before checkout',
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
  await verifyUsagePlus(d);
}

export const monetizationPlans = [
  membership([
    'monetization-plans',
    'Check central Usage, choose a plan, and activate Plus',
    'Open Usage from the global account menu, open Billing, compare Monthly and Yearly plans with tax disclosure, complete checkout and activation, and confirm Unlimited usage.',
    [
      'usage-free',
      'menu',
      'free',
      'yearly',
      'checkout',
      'trial',
      'active',
      'usage-plus',
    ],
    ['subscribe', 'open-provider-pages', 'free-trial', 'membership-renewal'],
    selectAndActivatePlan,
  ]),
];
