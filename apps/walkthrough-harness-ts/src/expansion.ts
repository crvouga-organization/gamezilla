import { providerOutage } from '@libs/billing-harness-ts/billing-provider-driver';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import { ranges } from '@libs/walkthrough-harness-ts/range';
import { expect } from '@playwright/test';
import { away } from './away';
import { catalogue } from './catalogue';
import { competition } from './competition';
import { continuity } from './continuity';
import { endings } from './endings';
import { firstUse } from './first-use';
import { guidance } from './guidance';
import { activate, membership, membershipPlans } from './membership';
import { chessRules } from './motifs';
import { openings } from './openings';
import { puzzles } from './puzzles';
import { recovery } from './recovery';
import { reports } from './reports';
import { signals } from './signals';

const outage = membership([
  'provider-outage',
  'Plus during a payment provider outage',
  'Complete a real local charge and return to plans six and eight days after a simulated period end. Restore the provider and check again.',
  ['paid', 'unconfirmed', 'grace', 'free', 'recovered'],
  ['unreachable-payment-provider'],
  async (d) => {
    const { a } = await activate(d);
    const fixture = providerOutage(d.stack);
    await fixture.start();
    try {
      for (const day of [6, 8] as const) {
        const tier = day === 6 ? 'paid' : 'free';
        await d.step(
          ['day-' + day, 'Provider unavailable', 'A'],
          'Reopen plans ' +
            day +
            ' days after period end with provider reads returning 503',
          'Access is ' + tier + ' and the existing plan cannot be bought twice',
          async () => {
            const hits = await fixture.hits();
            await fixture.agePeriod(day);
            await a.page.reload();
            await a.attribute(H.billingNotice, 'data-notice', 'unverified');
            await a.see(H.billingCheckAgain);
            await a.attribute(H.billingTier, 'data-tier', tier);
            await a.absent(H.billingSubscribe);
            await a.verify(
              'The online app attempted a provider read during the outage',
              async () => {
                await expect
                  .poll(fixture.hits, { timeout: 20000 })
                  .toBeGreaterThan(hits);
                return 'The local provider returned HTTP 503';
              }
            );
          }
        );
      }
    } finally {
      await fixture.stop();
    }
    await d.step(
      ['restore', 'Recovery', 'A'],
      'Restore provider access and check the plan again',
      'Plus returns within 30 seconds without a new checkout',
      async () => {
        const retry = a.loc(H.billingCheckAgain);
        if (await retry.isVisible()) await retry.click();
        await expect(a.loc(H.billingTier)).toHaveAttribute(
          'data-tier',
          'paid',
          { timeout: 30000 }
        );
        await a.attribute(H.billingTier, 'data-tier', 'paid');
        await a.attribute(H.billingStatus, 'data-state', 'active');
        await a.see(H.billingManage);
        await a.absent(H.billingCheckAgain);
        await a.absent(H.billingSubscribe);
      }
    );
  },
]);
export const expansion = [
  ranges,
  outage,
  ...reports,
  ...continuity,
  ...catalogue,
  ...puzzles,
  ...endings,
  ...guidance,
  ...firstUse,
  ...signals,
  ...recovery,
  ...membershipPlans,
  ...competition,
  ...away,
  openings,
  chessRules,
];
