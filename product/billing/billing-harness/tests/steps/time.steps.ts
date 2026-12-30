import { openBilling } from '@product/billing-harness/billing-actions';
import { subscriptionEntitlement } from '@product/billing-harness/billing-reads';
import { letTimePass } from '@product/test-world-harness/actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  cutConnection,
  otherDevice,
} from '@product/test-world-harness/platform';
import { focusActor } from '@product/test-world-harness/shell-actions';

const DAY_MS = 24 * 60 * 60 * 1000;
const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;

When('{int} days pass', async (w, days: number) => {
  await w.s.apply(letTimePass, days * DAY_MS);
});

When('{int} minutes pass', async (w, minutes: number) => {
  await w.s.apply(letTimePass, minutes * MINUTE_MS);
});

Given(
  '{actor} has been offline for {int} days',
  async (w, actor: Actor, days: number) => {
    await cutConnection(w, actor);
    await w.s.apply(letTimePass, days * DAY_MS);
  }
);

Then(
  '{actor} has a subscription entitlement within {int} seconds',
  async (w, actor: Actor, seconds: number) => {
    await w.s.apply(focusActor, actor);
    await w.s.until((harness) => subscriptionEntitlement(harness, actor), {
      pred: (shown) => shown === 'active',
      maxMs: seconds * SECOND_MS,
    });
  }
);

Then(
  "{actor}'s other device has a subscription entitlement within {int} seconds",
  async (w, actor: Actor, seconds: number) => {
    await w.s.apply(openBilling, otherDevice(actor));
    await w.s.until(
      (harness) => subscriptionEntitlement(harness, otherDevice(actor)),
      {
        pred: (shown) => shown === 'active',
        maxMs: seconds * SECOND_MS,
      }
    );
  }
);
