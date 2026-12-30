import { expect } from 'bun:test';
import { leaveBilling } from '@product/billing-harness/billing-actions';
import {
  billingButtonVisible,
  billingNotice,
  subscriptionShown,
} from '@product/billing-harness/billing-reads';
import {
  holdPaymentConfirmations,
  releasePaymentConfirmations,
} from '@product/billing-harness/provider-scenarios';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

const SHOWN_WAIT = { maxMs: 30_000, stepMs: 1_000 } as const;

Given('the payment provider is slow to confirm payments', async (w) => {
  await w.s.apply(holdPaymentConfirmations);
});

Given('{actor} has left the subscription offer', async (w, actor: Actor) => {
  await w.s.apply(leaveBilling, actor);
});

When("the payment provider confirms Alice's payment", async (w) => {
  await w.s.apply(releasePaymentConfirmations);
});

Then(
  '{actor} is told their payment is still being confirmed',
  async (w, actor: Actor) => {
    await w.s.until((harness) => billingNotice(harness, actor), {
      ...SHOWN_WAIT,
      pred: (notice) => notice === 'confirming',
    });
  }
);

Then(
  '{actor} is not told their payment is still being confirmed',
  async (w, actor: Actor) => {
    await w.s.until((harness) => subscriptionShown(harness, actor), {
      ...SHOWN_WAIT,
      pred: (shown) => shown !== null && shown.state !== 'loading',
    });
    expect(await w.s.read(billingNotice, actor)).not.toBe('confirming');
  }
);

Then(
  '{actor} is told to check again before paying again',
  async (w, actor: Actor) => {
    await w.s.until((harness) => billingNotice(harness, actor), {
      ...SHOWN_WAIT,
      pred: (notice) => notice === 'unconfirmed',
    });
    expect(await w.s.read(billingButtonVisible, actor, 'checkAgain')).toBe(
      true
    );
  }
);
