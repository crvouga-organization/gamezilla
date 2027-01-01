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
  1_000: 10.11,
  10_000: 15.2,
  100_000: 101.5,
  1_000_000: 1_050,
  4_000_000: 4_370,
  10_000_000: 11_300,
  100_000_000: 107_300,
  1_000_000_000: 1_028_000,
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
  onlineMatch: 13.18,
  joinFriend: 19.59,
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
