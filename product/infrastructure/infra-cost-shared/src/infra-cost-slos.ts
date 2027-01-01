import { assert } from '@platform/assert-shared/singleton';
import {
  ACTION_IDS,
  type ActionId,
  MEASURED_ACTIONS,
} from './infra-cost-actions';
import { FORECAST_MAU_TIERS, forecastAt } from './infra-cost-forecast';
import { pricePerMillionUsd } from './infra-cost-prices';

type ForecastPeople = (typeof FORECAST_MAU_TIERS)[number];

export type CostLimit = {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly limit: number;
  readonly actual: number;
  readonly passed: boolean;
  readonly tightenRecommended: boolean;
};

export const MONTHLY_LIMITS_USD: Readonly<Record<ForecastPeople, number>> = {
  1: 10.01,
  10: 10.01,
  100: 10.01,
  1_000: 10.08,
  10_000: 14.15,
  100_000: 88.4,
  1_000_000: 870,
  4_000_000: 3_630,
  10_000_000: 9_060,
  100_000_000: 88_800,
  1_000_000_000: 842_000,
};

export const ACTION_LIMITS_USD: Readonly<Record<ActionId, number>> = {
  firstVisit: 0,
  signIn: 26.2,
  openAfterPlay: 3.73,
  openAfterGame: 0,
  openAfterPuzzles: 0.35,
  openAfterFriend: 8.06,
  openAgain: 0,
  openSharedAgain: 7.96,
  openUnchanged: 2.67,
  openSpace: 0,
  stopSpace: 0,
  botGame: 0,
  puzzleFeed: 6.63,
  puzzle: 4.11,
  onlineMatch: 9.59,
  joinFriend: 21.25,
  friendGame: 22.38,
};

const WORTH_TIGHTENING = 0.95;
const FLAT_USD = 10;

function atMost(
  limit: Omit<CostLimit, 'passed' | 'tightenRecommended'>,
  flat = 0
): CostLimit {
  assert.ok(limit.limit >= flat, 'a limit covers the flat plans');
  return {
    ...limit,
    passed: limit.actual <= limit.limit,
    tightenRecommended:
      limit.actual - flat < (limit.limit - flat) * WORTH_TIGHTENING &&
      limit.limit - flat > 1,
  };
}

function grouped(people: number): string {
  return String(people).replaceAll(/\B(?=(?:\d{3})+$)/g, ',');
}

function monthlyLimits(): readonly CostLimit[] {
  return FORECAST_MAU_TIERS.map((people) =>
    atMost(
      {
        id: `month-${String(people)}`,
        name: `A month with ${grouped(people)} people`,
        unit: 'USD a month',
        limit: MONTHLY_LIMITS_USD[people],
        actual: forecastAt(people).bill.totalUsd,
      },
      FLAT_USD
    )
  );
}

function actionLimits(): readonly CostLimit[] {
  return ACTION_IDS.map((id) =>
    atMost({
      id: `action-${id}`,
      name: MEASURED_ACTIONS[id].name,
      unit: 'USD per million times',
      limit: ACTION_LIMITS_USD[id],
      actual: pricePerMillionUsd(id, 'now'),
    })
  );
}

export function costLimits(): readonly CostLimit[] {
  return [...monthlyLimits(), ...actionLimits()];
}
