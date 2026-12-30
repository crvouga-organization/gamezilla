import { expect, test } from 'bun:test';
import type { AccessRule, Facts } from '../src/subscription-judge';
import { judge } from '../src/subscription-judge';
import type { Look } from '../src/subscription-record';
import { GRACE_MS } from '../src/subscription-record';

const DAY_MS = 24 * 60 * 60 * 1000;
const ANN = 'ann';
const MONTH = 37 * DAY_MS;
const YEAR = 373 * DAY_MS;

function look(args: {
  readonly atMs: number;
  readonly paidUntilMs: number;
  readonly keptUntilMs: number;
  readonly hasAccess: boolean;
}): Look {
  const shared = {
    provider: 'stripe',
    id: 'sub_1',
    account: ANN,
    endsAtPeriodEnd: false,
    priceKey: null,
  };
  return {
    atMs: args.atMs,
    truth: {
      subscriptions: [
        {
          ...shared,
          item: 'item_1',
          customer: 'cus_1',
          standing: 'active',
          periodEndMs: args.paidUntilMs,
          endedAtMs: null,
        },
      ],
      charges: [],
      customers: new Map(),
      credits: new Map(),
    },
    kept: [
      {
        ...shared,
        standing: 'active',
        periodEndMs: args.keptUntilMs,
        credit: 0,
      },
    ],
    payments: [],
    links: [],
    granted: new Set(args.hasAccess ? [ANN] : []),
  };
}

function rulesBroken(before: Look, after: Look): readonly AccessRule[] {
  const facts: Facts = {
    refunded: new Set(),
    told: new Set(),
    paidUntil: new Map(),
    broken: new Map(),
  };
  judge({ before, after, deeds: [], disturbed: true, facts });
  return [...facts.broken.keys()];
}

const withoutAccessAt = (atMs: number, keptUntilMs: number): Look =>
  look({
    atMs,
    paidUntilMs: MONTH + 31 * DAY_MS,
    keptUntilMs,
    hasAccess: false,
  });

const switchedToAMonth = look({
  atMs: 7 * DAY_MS,
  paidUntilMs: MONTH,
  keptUntilMs: YEAR,
  hasAccess: true,
});

test('a year that became a month is owed until seven days after the month', () => {
  expect(
    rulesBroken(switchedToAMonth, withoutAccessAt(MONTH + GRACE_MS, MONTH))
  ).toEqual(['known-paid-time']);
  expect(
    rulesBroken(switchedToAMonth, withoutAccessAt(MONTH + GRACE_MS + 1, MONTH))
  ).toEqual([]);
});

test('a paid year that the server knew is owed until seven days after the year', () => {
  const subscribedForAYear = look({
    atMs: 7 * DAY_MS,
    paidUntilMs: YEAR,
    keptUntilMs: YEAR,
    hasAccess: true,
  });
  expect(
    rulesBroken(
      subscribedForAYear,
      withoutAccessAt(MONTH + GRACE_MS + 1, MONTH)
    )
  ).toEqual(['known-paid-time']);
});
