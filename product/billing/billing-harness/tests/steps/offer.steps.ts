import { expect } from 'bun:test';
import {
  billingNotice,
  subscriptionShown,
} from '@product/billing-harness/billing-reads';
import type { OfferPriceShown } from '@product/billing-harness/offer-reads';
import {
  dayAfterPeriodEnd,
  entitlementLastDayShown,
  freeTrialEndDay,
  freeTrialOffered,
  freeTrialPromised,
  freeTrialShown,
  offeredNewCard,
  offerPriceShown,
  subscribePriceShown,
} from '@product/billing-harness/offer-reads';
import { switchSubscriptionInterval } from '@product/billing-harness/portal-actions';
import { runFreeTrialToDaysLeft } from '@product/billing-harness/provider-scenarios';
import { Handles } from '@product/test-ids-shared/handles';
import { Given, Then } from '@product/test-world-harness/define';
import { shownText } from '@product/test-world-harness/observations';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const MONTHLY = 'subscription_monthly';
const YEARLY = 'subscription_yearly';
const SHOWN_WAIT = { maxMs: 60_000, stepMs: 1_000 } as const;

async function priceWhere(
  w: HarnessWorld,
  actor: Actor,
  priceKey: string,
  match: (price: OfferPriceShown) => boolean
): Promise<OfferPriceShown | null> {
  return await w.s.until(
    (harness) => offerPriceShown(harness, actor, priceKey),
    {
      ...SHOWN_WAIT,
      pred: (price) => price !== null && match(price),
    }
  );
}

Given(
  '{actor} has {int} days left in the free trial',
  async (w, actor: Actor, days: number) => {
    await w.s.apply(runFreeTrialToDaysLeft, actor, days);
  }
);

Given(
  '{actor} has switched the subscription to the yearly option in the billing portal',
  async (w, actor: Actor) => {
    await w.s.apply(switchSubscriptionInterval, actor, YEARLY);
  }
);

Then(
  '{actor} sees the monthly option at {word} a month',
  async (w, actor: Actor, amount: string) => {
    const price = await priceWhere(w, actor, MONTHLY, () => true);
    expect(price).toMatchObject({ amount, per: 'month' });
  }
);

Then(
  '{actor} sees the yearly option at {word} a year, {word} a month, saving {int}%',
  async (w, actor: Actor, ...shown: [string, string, number]) => {
    const [amount, perMonth, savingPercent] = shown;
    const price = await priceWhere(w, actor, YEARLY, () => true);
    expect(price).toMatchObject({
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
  '{actor} sees the monthly option marked as their current billing interval',
  async (w, actor: Actor) => {
    await priceWhere(w, actor, MONTHLY, (price) => price.current);
  }
);

Then(
  '{actor} sees the yearly option marked as their current billing interval',
  async (w, actor: Actor) => {
    await priceWhere(w, actor, YEARLY, (price) => price.current);
  }
);

Then(
  '{actor} sees the monthly option not marked as their current billing interval',
  async (w, actor: Actor) => {
    expect(await w.s.read(offerPriceShown, actor, MONTHLY)).toMatchObject({
      current: false,
    });
  }
);

Then(
  '{actor} sees the yearly option not marked as their current billing interval',
  async (w, actor: Actor) => {
    expect(await w.s.read(offerPriceShown, actor, YEARLY)).toMatchObject({
      current: false,
    });
  }
);

Then(
  '{actor} sees their subscription entitlement lasts until {int} days after the period end',
  async (w, actor: Actor, days: number) => {
    const expected = await w.s.read(dayAfterPeriodEnd, actor, days);
    expect(expected).not.toBeNull();
    const shown = await w.s.until(
      (harness) => entitlementLastDayShown(harness, actor),
      { ...SHOWN_WAIT, pred: (day) => day === expected }
    );
    expect(shown).toBe(expected);
  }
);

Then(
  '{actor} is not told a last day of the subscription entitlement',
  async (w, actor: Actor) => {
    await w.s.until((harness) => subscriptionShown(harness, actor), {
      ...SHOWN_WAIT,
      pred: (shown) => shown !== null && shown.state !== 'loading',
    });
    expect(await w.s.read(entitlementLastDayShown, actor)).toBeNull();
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
