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
  1_000: 10.19,
  10_000: 16.7,
  100_000: 119.5,
  1_000_000: 1_360,
  4_000_000: 5_590,
  10_000_000: 14_350,
  100_000_000: 138_000,
  1_000_000_000: 1_335_000,
};

export const ACTION_LIMITS_USD: Readonly<Record<ActionId, number>> = {
  firstVisit: 0,
  signIn: 26.3,
  openAfterPlay: 5.32,
  openAfterGame: 0.35,
  openAfterPuzzles: 0.39,
  openAfterFriend: 9.48,
  openAgain: 0.35,
  openSharedAgain: 10.45,
  openUnchanged: 2.72,
  openSpace: 0.09,
  stopSpace: 0.05,
  botGame: 0.27,
  puzzleFeed: 5.77,
  puzzle: 4.27,
  onlineMatch: 19,
  joinFriend: 21.55,
  friendGame: 28.7,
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
