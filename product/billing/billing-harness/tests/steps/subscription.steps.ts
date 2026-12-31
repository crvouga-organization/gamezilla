import { expect } from 'bun:test';
import { openBilling } from '@product/billing-harness/billing-actions';
import type { BillingObserveKind } from '@product/billing-harness/billing-provider-driver';
import type { SubscriptionShown } from '@product/billing-harness/billing-reads';
import {
  currentPriceKey,
  serverSubscriptionRow,
  subscriptionShown,
} from '@product/billing-harness/billing-reads';
import {
  cancelSubscription,
  payWithNewCard,
  resumeSubscription,
  switchSubscriptionInterval,
} from '@product/billing-harness/portal-actions';
import {
  observeSubscription,
  providerEvent,
} from '@product/billing-harness/provider-scenarios';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { Handles } from '@product/test-ids-shared/handles';
import { letTimePass } from '@product/test-world-harness/actions';
import { Given, Step, Then, When } from '@product/test-world-harness/define';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import { nodeText } from '@product/test-world-harness/observations';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { recall, remember } from '@product/test-world-harness/spec-world';

const MONTHLY = 'subscription_monthly';
const YEARLY = 'subscription_yearly';
const PRICE_KEYS = [MONTHLY, YEARLY] as const;
const SHOWN_WAIT = { maxMs: 60_000, stepMs: 1_000 } as const;

const renewalKey = (actor: Actor) => `billing-renewal-before:${actor}`;

async function onBilling(w: HarnessWorld, actor: Actor): Promise<void> {
  if ((await w.s.read(subscriptionShown, actor)) === null) {
    await w.s.apply(openBilling, actor);
  }
}

async function shownWhere(
  w: HarnessWorld,
  actor: Actor,
  match: (shown: SubscriptionShown) => boolean
): Promise<SubscriptionShown> {
  await onBilling(w, actor);
  const shown = await w.s.until(
    (harness) => subscriptionShown(harness, actor),
    {
      ...SHOWN_WAIT,
      pred: (candidate) => candidate !== null && match(candidate),
    }
  );
  if (shown === null) throw new Error(`${actor}'s billing screen is not open`);
  return shown;
}

async function expectPriceKey(
  w: HarnessWorld,
  actor: Actor,
  priceKey: (typeof PRICE_KEYS)[number]
): Promise<void> {
  await onBilling(w, actor);
  await w.s.until((harness) => currentPriceKey(harness, actor, PRICE_KEYS), {
    ...SHOWN_WAIT,
    pred: (shown) => shown === priceKey,
  });
}

async function rememberRenewal(w: HarnessWorld, actor: Actor): Promise<void> {
  const shown = await shownWhere(w, actor, (s) => s.periodEndMs !== null);
  remember(w, renewalKey(actor), shown.periodEndMs);
}

async function observe(
  w: HarnessWorld,
  actor: Actor,
  kind: BillingObserveKind
): Promise<void> {
  await w.s.apply(observeSubscription, actor, kind);
}

When("{actor}'s billing period ends", async (w, actor: Actor) => {
  await rememberRenewal(w, actor);
  await observe(w, actor, 'period_end');
});

Given("{actor}'s free trial has ended", async (w, actor: Actor) => {
  await observe(w, actor, 'period_end');
  await shownWhere(
    w,
    actor,
    (shown) => shown.state !== 'trialing' && shown.state !== 'canceling'
  );
});

When("{actor}'s payment fails", async (w, actor: Actor) => {
  await observe(w, actor, 'payment_failed');
});

Given("{actor}'s payment has failed", async (w, actor: Actor) => {
  await observe(w, actor, 'payment_failed');
  await shownWhere(w, actor, (shown) => shown.state === 'delinquent');
});

When("{actor}'s payment recovers", async (w, actor: Actor) => {
  await observe(w, actor, 'payment_recovered');
});

When(
  "the payment provider gives up on {actor}'s payment",
  async (w, actor: Actor) => {
    await observe(w, actor, 'payment_retries_exhausted');
  }
);

When(
  "{actor}'s subscription is canceled immediately",
  async (w, actor: Actor) => {
    await observe(w, actor, 'cancel_now');
  }
);

Given(
  "{actor}'s subscription has been canceled immediately",
  async (w, actor: Actor) => {
    await observe(w, actor, 'cancel_now');
    await shownWhere(w, actor, (shown) => shown.state === 'ended');
  }
);

async function untilPeriodEnd(
  s: ProductHarness,
  actor: Actor
): Promise<number> {
  const accountId = await accountIdOf(s, actor);
  if (accountId === null) return 0;
  const row = await serverSubscriptionRow(s, accountId);
  if (row?.current_period_end == null) return 0;
  const end = Date.parse(row.current_period_end);
  if (Number.isNaN(end)) return 0;
  return Math.max(0, end - s.session.ports.clock.now());
}

When("{actor}'s billing period has run out", async (w, actor: Actor) => {
  await w.s.apply(providerEvent, actor, 'run_out_period');
  const gap = await w.s.read(untilPeriodEnd, actor);
  if (gap > 0) await w.s.apply(letTimePass, gap);
});

Given("{actor}'s billing period has ended", async (w, actor: Actor) => {
  const accountId = await w.s.read(accountIdOf, actor);
  if (accountId === null) throw new Error(`${actor} is not signed in`);
  const before = await w.s.read(serverSubscriptionRow, accountId);
  await w.s.apply(providerEvent, actor, 'run_out_period');
  await w.s.until((s) => serverSubscriptionRow(s, accountId), {
    maxMs: 60_000,
    pred: (row) =>
      row !== null &&
      (row.status !== before?.status ||
        row.current_period_end !== before?.current_period_end),
  });
});

When("{actor}'s payment is refunded", async (w, actor: Actor) => {
  await w.s.apply(providerEvent, actor, 'refund');
});

Given("{actor}'s payment has been refunded", async (w, actor: Actor) => {
  await w.s.apply(providerEvent, actor, 'refund');
  await shownWhere(w, actor, (shown) => shown.state === 'ended');
});

Given("{actor}'s card has expired", async (w, actor: Actor) => {
  await w.s.apply(providerEvent, actor, 'expire_card');
});

Given(
  "{actor}'s renewal on the expired card has failed",
  async (w, actor: Actor) => {
    await observe(w, actor, 'period_end');
    await shownWhere(w, actor, (shown) => shown.state === 'delinquent');
  }
);

When(
  '{actor} pays with a new card in the billing portal',
  async (w, actor: Actor) => {
    await w.s.apply(payWithNewCard, actor);
  }
);

When(
  '{actor} cancels the subscription in the billing portal',
  async (w, actor: Actor) => {
    await w.s.apply(cancelSubscription, actor);
  }
);

Given(
  '{actor} has canceled the subscription in the billing portal',
  async (w, actor: Actor) => {
    await w.s.apply(cancelSubscription, actor);
    await shownWhere(w, actor, (shown) => shown.state === 'canceling');
  }
);

Given(
  '{actor} has renewed the subscription in the billing portal',
  async (w, actor: Actor) => {
    await w.s.apply(resumeSubscription, actor);
    await shownWhere(w, actor, (shown) => shown.state !== 'canceling');
  }
);

When(
  '{actor} renews the subscription in the billing portal',
  async (w, actor: Actor) => {
    await w.s.apply(resumeSubscription, actor);
  }
);

When(
  '{actor} switches the subscription to the yearly option in the billing portal',
  async (w, actor: Actor) => {
    await rememberRenewal(w, actor);
    await w.s.apply(switchSubscriptionInterval, actor, YEARLY);
  }
);

When(
  '{actor} switches the subscription to the monthly option in the billing portal',
  async (w, actor: Actor) => {
    await rememberRenewal(w, actor);
    await w.s.apply(switchSubscriptionInterval, actor, MONTHLY);
  }
);

async function renewalCents(w: HarnessWorld, actor: Actor): Promise<number> {
  await onBilling(w, actor);
  const priceKey = await w.s.until(
    (harness) => currentPriceKey(harness, actor, PRICE_KEYS),
    {
      ...SHOWN_WAIT,
      pred: (shown) => shown !== null,
    }
  );
  const spec = Object.values(SUBSCRIPTION_OFFER.prices).find(
    (price) => price.key === priceKey
  );
  if (spec === undefined) {
    throw new Error(
      `${actor}'s billing screen shows no current billing interval`
    );
  }
  return spec.unitAmount;
}

const COVERED_RENEWALS = 36;

Given(
  "{actor}'s subscription credit no longer covers a renewal",
  async (w, actor: Actor) => {
    for (let step = 0; step < COVERED_RENEWALS; step += 1) {
      const due = await renewalCents(w, actor);
      const shown = await shownWhere(w, actor, () => true);
      if (shown.creditCents < due) return;
      const before = shown.creditCents;
      await observe(w, actor, 'period_end');
      await shownWhere(
        w,
        actor,
        (next) =>
          next.creditCents < before &&
          (next.state === 'active' || next.state === 'trialing')
      );
    }
    throw new Error(
      `${actor}'s subscription credit still covers the next renewal`
    );
  }
);

Then("{actor}'s subscription is trialing", async (w, actor: Actor) => {
  await shownWhere(w, actor, (shown) => shown.state === 'trialing');
});

Then("{actor}'s subscription is active", async (w, actor: Actor) => {
  await shownWhere(w, actor, (shown) => shown.state === 'active');
});

Then(
  "{actor}'s subscription is (still )delinquent",
  async (w, actor: Actor) => {
    await shownWhere(w, actor, (shown) => shown.state === 'delinquent');
  }
);

Then("{actor}'s subscription has ended", async (w, actor: Actor) => {
  await shownWhere(w, actor, (shown) => shown.state === 'ended');
});

Then(
  "{actor}'s subscription is trialing on the monthly option",
  async (w, actor: Actor) => {
    await shownWhere(w, actor, (shown) => shown.state === 'trialing');
    await expectPriceKey(w, actor, MONTHLY);
  }
);

Then(
  "{actor}'s subscription is active on the monthly option",
  async (w, actor: Actor) => {
    await shownWhere(w, actor, (shown) => shown.state === 'active');
    await expectPriceKey(w, actor, MONTHLY);
  }
);

Then(
  "{actor}'s subscription is active on the yearly option",
  async (w, actor: Actor) => {
    await shownWhere(w, actor, (shown) => shown.state === 'active');
    await expectPriceKey(w, actor, YEARLY);
  }
);

Then(
  "{actor}'s subscription is on the yearly option",
  async (w, actor: Actor) => {
    await expectPriceKey(w, actor, YEARLY);
  }
);

Then(
  "{actor}'s subscription is set to end at the period end",
  async (w, actor: Actor) => {
    await shownWhere(w, actor, (shown) => shown.state === 'canceling');
  }
);

Then(
  "{actor}'s subscription is no longer set to end at the period end",
  async (w, actor: Actor) => {
    await shownWhere(w, actor, (shown) => shown.state !== 'canceling');
  }
);

Step(
  '{actor} has subscription credit from the yearly option',
  async (w, actor: Actor) => {
    await onBilling(w, actor);
    const priceKey = await w.s.until(
      (harness) => currentPriceKey(harness, actor, PRICE_KEYS),
      {
        ...SHOWN_WAIT,
        pred: (shown) => shown !== null,
      }
    );
    const shown = await shownWhere(w, actor, () => true);
    if (shown.creditCents <= 0 && priceKey === YEARLY) {
      await w.s.apply(switchSubscriptionInterval, actor, MONTHLY);
    }
    const next = await shownWhere(
      w,
      actor,
      (candidate) => candidate.creditCents > 0
    );
    expect(next.creditCents).toBeGreaterThan(0);
    const text = await w.s.read(nodeText, actor, [Handles.billingCredit]);
    expect(text ?? '').toMatch(/Subscription credit/i);
    expect(text ?? '').toMatch(/yearly option/i);
  }
);

Then("{actor}'s renewal date moves later", async (w, actor: Actor) => {
  const before = recall(w, renewalKey(actor));
  if (typeof before !== 'number')
    throw new Error(`${actor}'s renewal date was not remembered`);
  const shown = await shownWhere(
    w,
    actor,
    (candidate) => (candidate.periodEndMs ?? 0) > before
  );
  expect(shown.periodEndMs ?? 0).toBeGreaterThan(before);
});
