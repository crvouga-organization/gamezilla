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
  1: 10.05,
  10: 10.05,
  100: 10.05,
  1_000: 10.05,
  10_000: 11.5,
  100_000: 38,
  1_000_000: 290,
  10_000_000: 3_300,
  100_000_000: 33_000,
  1_000_000_000: 320_000,
};

export const ACTION_LIMITS_USD: Readonly<Record<ActionId, number>> = {
  firstVisit: 0,
  signIn: 28,
  openAfterPlay: 6,
  openAfterGame: 2.2,
  openAfterPuzzles: 3.1,
  openAfterFriend: 9,
  openAgain: 9.3,
  openUnchanged: 2.8,
  openSpace: 15.5,
  stopSpace: 10.2,
  botGame: 2.4,
  puzzleFeed: 7,
  puzzle: 7.5,
  onlineMatch: 22,
  joinFriend: 23,
  friendGame: 21,
};

const WORTH_TIGHTENING = 0.8;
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
