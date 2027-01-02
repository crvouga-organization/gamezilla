import { expect } from 'bun:test';
import { openBilling } from '@product/billing-harness/billing-actions';
import { subscriptionEntitlement } from '@product/billing-harness/billing-reads';
import {
  observeSubscription,
  providerEvent,
} from '@product/billing-harness/provider-scenarios';
import {
  closeApp,
  letTimePass,
  restartApp,
} from '@product/test-world-harness/actions';
import { Given } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

const DAY_MS = 24 * 60 * 60 * 1_000;

Given(
  "{actor}'s subscription entitlement has ended",
  async (w, actor: Actor) => {
    await w.s.apply(observeSubscription, actor, 'cancel_now');
    // Away with the app closed: an open app stops an empty space left idle.
    await w.s.apply(closeApp, actor);
    await w.s.apply(providerEvent, actor, 'run_out_period');
    await w.s.apply(letTimePass, 8 * DAY_MS);
    await w.s.apply(restartApp, actor);
    await w.s.apply(openBilling, actor);
    expect(
      await w.s.until((s) => subscriptionEntitlement(s, actor), {
        maxMs: 20_000,
        pred: (entitlement) => entitlement === 'none',
      })
    ).toBe('none');
  }
);
