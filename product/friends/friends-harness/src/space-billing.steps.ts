import { expect } from 'bun:test';
import {
  observeSubscription,
  openBilling,
  providerEvent,
} from '@product/billing-harness/billing-actions';
import { billingTier } from '@product/billing-harness/billing-reads';
import { letTimePass } from '@product/test-world-harness/actions';
import { Given } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

const DAY_MS = 24 * 60 * 60 * 1_000;

Given("{actor}'s paid access has ended", async (w, actor: Actor) => {
  await w.s.apply(observeSubscription, actor, 'cancel_now');
  await w.s.apply(providerEvent, actor, 'run_out_period');
  await w.s.apply(letTimePass, 8 * DAY_MS);
  await w.s.apply(openBilling, actor);
  expect(
    await w.s.until((s) => billingTier(s, actor), {
      maxMs: 20_000,
      pred: (tier) => tier === 'free',
    })
  ).toBe('free');
});
