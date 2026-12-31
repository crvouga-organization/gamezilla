import { expect } from 'bun:test';
import {
  openBilling,
  subscribeToOffer,
} from '@product/billing-harness/billing-actions';
import {
  billingButtonVisible,
  billingNotice,
  subscriptionEntitlement,
} from '@product/billing-harness/billing-reads';
import {
  cutOffPaymentProvider,
  providerEvent,
  releasePaymentConfirmations,
} from '@product/billing-harness/provider-scenarios';
import { letTimePass } from '@product/test-world-harness/actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { focusActor } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const DAY_MS = 24 * 60 * 60 * 1000;
const SHOWN_WAIT = { maxMs: 30_000, stepMs: 1_000 } as const;

async function runOutUnreached(w: HarnessWorld, actor: Actor): Promise<void> {
  await w.s.apply(cutOffPaymentProvider);
  await w.s.apply(providerEvent, actor, 'run_out_period');
}

Given('the payment provider cannot be reached', async (w) => {
  await w.s.apply(cutOffPaymentProvider);
});

Given('the payment provider can be reached again', async (w) => {
  await w.s.apply(releasePaymentConfirmations);
});

Given(
  "{actor}'s billing period has run out while the payment provider cannot be reached",
  async (w, actor: Actor) => {
    await runOutUnreached(w, actor);
  }
);

Given(
  "{actor}'s subscription entitlement has stopped after {int} days past the period end without reaching the payment provider",
  async (w, actor: Actor, days: number) => {
    await w.s.apply(signInWithGoogle, actor);
    await w.s.apply(openBilling, actor);
    await w.s.apply(subscribeToOffer, actor);
    await runOutUnreached(w, actor);
    await w.s.apply(letTimePass, days * DAY_MS);
    await w.s.apply(openBilling, actor);
    await w.s.apply(focusActor, actor);
    await w.s.until((harness) => subscriptionEntitlement(harness, actor), {
      ...SHOWN_WAIT,
      pred: (shown) => shown === 'none',
    });
  }
);

Then(
  '{actor} is told their subscription could not be confirmed yet',
  async (w, actor: Actor) => {
    await w.s.apply(openBilling, actor);
    await w.s.until((harness) => billingNotice(harness, actor), {
      ...SHOWN_WAIT,
      pred: (notice) => notice === 'unverified',
    });
    expect(await w.s.read(billingButtonVisible, actor, 'checkAgain')).toBe(
      true
    );
  }
);
