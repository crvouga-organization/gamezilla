import { expect } from 'bun:test';

import {
  runFreeTrialToDaysLeft,
  switchSubscriptionInterval,
} from '@product/billing-harness/billing-actions';
import type { PlanShown } from '@product/billing-harness/billing-plans-reads';
import {
  dayAfterPeriodEnd,
  freeTrialEndDay,
  freeTrialOffered,
  freeTrialPromised,
  freeTrialShown,
  offeredNewCard,
  paidAccessLastDayShown,
  planShown,
  subscribePriceShown,
} from '@product/billing-harness/billing-plans-reads';
import {
  billingNotice,
  subscriptionShown,
} from '@product/billing-harness/billing-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { Given, Then } from '@product/test-world-harness/define';
import { shownText } from '@product/test-world-harness/observations';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const MONTHLY = 'subscription_monthly';
const YEARLY = 'subscription_yearly';
const SHOWN_WAIT = { maxMs: 60_000, stepMs: 1_000 } as const;

async function planWhere(
  w: HarnessWorld,
  actor: Actor,
  priceKey: string,
  match: (plan: PlanShown) => boolean
): Promise<PlanShown | null> {
  return await w.s.until((harness) => planShown(harness, actor, priceKey), {
    ...SHOWN_WAIT,
    pred: (plan) => plan !== null && match(plan),
  });
}

Given(
  '{actor} has {int} days left in the free trial',
  async (w, actor: Actor, days: number) => {
    await w.s.apply(runFreeTrialToDaysLeft, actor, days);
  }
);

Given(
  '{actor} has switched the subscription to the yearly plan in the billing portal',
  async (w, actor: Actor) => {
    await w.s.apply(switchSubscriptionInterval, actor, YEARLY);
  }
);

Then(
  '{actor} sees the monthly plan at {word} a month',
  async (w, actor: Actor, amount: string) => {
    const plan = await planWhere(w, actor, MONTHLY, () => true);
    expect(plan).toMatchObject({ amount, per: 'month' });
  }
);

Then(
  '{actor} sees the yearly plan at {word} a year, {word} a month, saving {int}%',
  async (w, actor: Actor, ...shown: [string, string, number]) => {
    const [amount, perMonth, savingPercent] = shown;
    const plan = await planWhere(w, actor, YEARLY, () => true);
    expect(plan).toMatchObject({
      amount,
      per: 'year',
      perMonth,
      savingPercent,
    });
  }
);

Then(
  '{actor} sees that play is free without ads and the subscription adds an optional profile badge and exclusive themes',
  async (w, actor: Actor) => {
    const benefits = await w.s.read(shownText, actor, [
      Handles.billingBenefits,
    ]);
    expect(benefits).toContain('free without ads');
    expect(benefits).toContain('optional profile badge');
    expect(benefits).toContain('Exclusive themes for your profile');
    expect(benefits).toContain('spaces you host');
  }
);

Then(
  '{actor} is offered a {int}-day free trial',
  async (w, actor: Actor, days: number) => {
    expect(await w.s.read(freeTrialOffered, actor)).toBe(days);
  }
);

Then('{actor} is not offered a free trial', async (w, actor: Actor) => {
  expect(await w.s.read(freeTrialPromised, actor)).toBe(false);
});

Then(
  '{actor} is told subscribing costs {word} a month from the first day',
  async (w, actor: Actor, amount: string) => {
    expect(await w.s.read(subscribePriceShown, actor)).toEqual({
      amount,
      per: 'month',
      from: 'first day',
    });
  }
);

Then(
  '{actor} sees their free trial ends in {int} days',
  async (w, actor: Actor, days: number) => {
    await w.s.until((harness) => freeTrialShown(harness, actor), {
      ...SHOWN_WAIT,
      pred: (trial) => trial?.daysLeft === days,
    });
  }
);

Then('{actor} sees the day their free trial ends', async (w, actor: Actor) => {
  const trial = await w.s.read(freeTrialShown, actor);
  expect(trial?.endsOn ?? null).not.toBeNull();
  expect(trial?.endsOn).toBe(await w.s.read(freeTrialEndDay, actor));
});

Then(
  '{actor} sees the monthly plan marked as their current plan',
  async (w, actor: Actor) => {
    await planWhere(w, actor, MONTHLY, (plan) => plan.current);
  }
);

Then(
  '{actor} sees the yearly plan marked as their current plan',
  async (w, actor: Actor) => {
    await planWhere(w, actor, YEARLY, (plan) => plan.current);
  }
);

Then(
  '{actor} sees the monthly plan not marked as their current plan',
  async (w, actor: Actor) => {
    expect(await w.s.read(planShown, actor, MONTHLY)).toMatchObject({
      current: false,
    });
  }
);

Then(
  '{actor} sees the yearly plan not marked as their current plan',
  async (w, actor: Actor) => {
    expect(await w.s.read(planShown, actor, YEARLY)).toMatchObject({
      current: false,
    });
  }
);

Then(
  '{actor} sees their paid access lasts until {int} days after the period end',
  async (w, actor: Actor, days: number) => {
    const expected = await w.s.read(dayAfterPeriodEnd, actor, days);
    expect(expected).not.toBeNull();
    const shown = await w.s.until(
      (harness) => paidAccessLastDayShown(harness, actor),
      { ...SHOWN_WAIT, pred: (day) => day === expected }
    );
    expect(shown).toBe(expected);
  }
);

Then(
  '{actor} is not told a last day of paid access',
  async (w, actor: Actor) => {
    await w.s.until((harness) => subscriptionShown(harness, actor), {
      ...SHOWN_WAIT,
      pred: (shown) => shown !== null && shown.state !== 'loading',
    });
    expect(await w.s.read(paidAccessLastDayShown, actor)).toBeNull();
  }
);

Then('{actor} is told their payment failed', async (w, actor: Actor) => {
  await w.s.until((harness) => billingNotice(harness, actor), {
    ...SHOWN_WAIT,
    pred: (notice) => notice === 'delinquent',
  });
});

Then('{actor} is not told a payment failed', async (w, actor: Actor) => {
  expect(await w.s.read(billingNotice, actor)).not.toBe('delinquent');
});

Then('{actor} is offered to pay with a new card', async (w, actor: Actor) => {
  expect(await w.s.read(offeredNewCard, actor)).toBe(true);
});

Then(
  '{actor} is not offered to pay with a new card',
  async (w, actor: Actor) => {
    expect(await w.s.read(offeredNewCard, actor)).toBe(false);
  }
);
