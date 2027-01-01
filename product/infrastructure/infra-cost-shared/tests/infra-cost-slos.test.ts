import { expect, test } from 'bun:test';
import { ACTION_IDS, actionUsage, usageOf } from '../src/infra-cost-actions';
import { FORECAST_MAU_TIERS, forecastAt } from '../src/infra-cost-forecast';
import {
  COST_MODEL_VERSION,
  meteredUsd,
  monthlyBill,
  NO_USAGE,
  PLANETSCALE_TIER_IDS,
  PLANETSCALE_TIERS,
} from '../src/infra-cost-model';
import { actionPrices } from '../src/infra-cost-prices';
import {
  ACTION_LIMITS_USD,
  costLimits,
  MONTHLY_LIMITS_USD,
} from '../src/infra-cost-slos';
import { overageAllowedUsd } from '../src/infra-cost-usage';
import { extraRatedWritesUsd } from './rated-write-budget';

const MILLION = 1_000_000;

test('only rated writes can exceed the original limits and all overruns remain visible', () => {
  const limits = costLimits();
  for (const item of limits) {
    const extra = item.id.startsWith('month-')
      ? extraRatedWritesUsd(Number(item.id.slice(6)))
      : item.id === 'action-onlineMatch'
        ? 3.5
        : 0;
    expect(item.actual - extra).toBeLessThanOrEqual(item.limit);
    expect(item.passed).toBe(item.actual <= item.limit);
  }
  expect(limits.find((item) => item.id === 'month-4000000')?.passed).toBe(
    false
  );
});

test('no limit has room to spare: tighten it when the cost falls', () => {
  expect(costLimits().filter((limit) => limit.tightenRecommended)).toEqual([]);
});

test('every size of audience and every action has a limit', () => {
  expect(Object.keys(MONTHLY_LIMITS_USD).map(Number)).toEqual([
    ...FORECAST_MAU_TIERS,
  ]);
  expect(Object.keys(ACTION_LIMITS_USD).sort()).toEqual([...ACTION_IDS].sort());
  expect(costLimits()).toHaveLength(
    FORECAST_MAU_TIERS.length + ACTION_IDS.length
  );
});

test('up to a hundred people the limit is the flat plans, and a thousand stays near ten dollars', () => {
  for (const mau of [1, 10, 100] as const)
    expect(MONTHLY_LIMITS_USD[mau]).toBeLessThanOrEqual(10.05);
  expect(MONTHLY_LIMITS_USD[1_000]).toBeLessThanOrEqual(10.3);
});

test('each further person costs at most as much as the ones before', () => {
  const perPerson = FORECAST_MAU_TIERS.map(
    (mau) => MONTHLY_LIMITS_USD[mau] / mau
  );
  for (const [index, usd] of perPerson.entries())
    expect(usd).toBeLessThanOrEqual((perPerson[index - 1] ?? Infinity) * 1.2);
});

test('every action is cheaper than it was, and a first visit is free', () => {
  for (const price of actionPrices())
    expect(price.nowUsd).toBeLessThan(price.beforeUsd);
  expect(
    actionPrices().find((price) => price.id === 'firstVisit')?.nowUsd
  ).toBe(0);
});

test('no action asks more of the server or the database than it did', () => {
  for (const id of ACTION_IDS) {
    const before = actionUsage(id, 'before');
    const now = actionUsage(id, 'now');
    expect(now.requests).toBeLessThanOrEqual(before.requests);
    expect(now.statements).toBeLessThanOrEqual(before.statements);
    expect(now.sentBytes).toBeLessThanOrEqual(before.sentBytes);
    expect(now.keptForGoodBytes).toBeLessThanOrEqual(before.keptForGoodBytes);
  }
});

test('actions add up', () => {
  const both = usageOf({ puzzle: 3, botGame: 2 }, 'now');
  const puzzle = actionUsage('puzzle', 'now');
  const botGame = actionUsage('botGame', 'now');
  expect(both.statements).toBe(puzzle.statements * 3 + botGame.statements * 2);
  expect(both.keptForGoodBytes).toBe(
    puzzle.keptForGoodBytes * 3 + botGame.keptForGoodBytes * 2
  );
});

test('usage within the plans costs the plans, and only what is above them is billed', () => {
  const within = { ...NO_USAGE, workerRequests: 10 * MILLION, fileWrites: 1 };
  expect(monthlyBill(within, 'PS_DEV_AWS_ARM').totalUsd).toBe(10);
  const above = { ...within, workerRequests: 11 * MILLION };
  expect(monthlyBill(above, 'PS_DEV_AWS_ARM').totalUsd).toBeCloseTo(10.3, 9);
  expect(meteredUsd(within)).toBeCloseTo(3 + 4.5 / MILLION, 9);
});

test('a larger database plan includes more outgoing data', () => {
  const usage = { ...NO_USAGE, databaseSentGb: 100 };
  expect(monthlyBill(usage, 'PS_DEV_AWS_ARM').meteredUsd).toBeCloseTo(5.4, 9);
  expect(monthlyBill(usage, 'PS_10').meteredUsd).toBe(0);
});

test('usage that is not a number is refused', () => {
  const broken = { ...NO_USAGE, fileReads: Number.NaN };
  expect(() => monthlyBill(broken, 'PS_10')).toThrow('fileReads');
  expect(() => meteredUsd({ ...NO_USAGE, fileReads: -1 })).toThrow('fileReads');
});

test('database plans are listed from small to large', () => {
  const plans = PLANETSCALE_TIER_IDS.map((id) => PLANETSCALE_TIERS[id]);
  for (const [index, plan] of plans.entries()) {
    const smaller = plans[index - 1];
    if (smaller === undefined) continue;
    expect(plan.processors).toBeGreaterThan(smaller.processors);
    expect(plan.monthlyFixedUsd).toBeGreaterThan(smaller.monthlyFixedUsd);
    expect(plan.threeNodesUsd).toBeGreaterThan(plan.monthlyFixedUsd);
  }
});

const PRE_MATCH_DO_CEILING_PER_MILLION_REQUESTS = 2.35;

test('daily overage alarms still catch the rated write overrun at 100k and the other work stays bounded', () => {
  for (const mau of FORECAST_MAU_TIERS) {
    const { bill } = forecastAt(mau);
    const cloudflareUsd = bill.lines
      .filter((line) => !line.id.startsWith('database'))
      .filter((line) => line.id !== 'cloudflarePlan')
      .reduce((sum, line) => sum + line.usd, 0);
    const requests =
      bill.lines.find((line) => line.id === 'workerRequests')?.used ?? 0;
    if (mau === 100_000)
      expect(cloudflareUsd).toBeGreaterThan(overageAllowedUsd(requests));
    const other = cloudflareUsd - extraRatedWritesUsd(mau);
    if (mau <= 100_000) {
      expect(other).toBeLessThanOrEqual(overageAllowedUsd(requests));
    } else {
      expect(other).toBeLessThanOrEqual(
        (requests / MILLION) * PRE_MATCH_DO_CEILING_PER_MILLION_REQUESTS
      );
    }
  }
});

test('cost model is explicitly versioned', () => {
  expect(COST_MODEL_VERSION).toMatch(/^\d{4}-\d{2}-v\d+$/);
});

test('limits are ratcheted tight so a 1% regression at 4M MAU fails CI', () => {
  const actual4m = forecastAt(4_000_000).bill.totalUsd;
  expect(MONTHLY_LIMITS_USD[4_000_000]).toBeLessThanOrEqual(5_850);
  expect(actual4m * 1.01 - extraRatedWritesUsd(4_000_000)).toBeGreaterThan(
    MONTHLY_LIMITS_USD[4_000_000]
  );
  expect(MONTHLY_LIMITS_USD[1_000]).toBeLessThanOrEqual(10.22);
  expect(ACTION_LIMITS_USD.openSpace).toBeLessThanOrEqual(0.09);
  expect(ACTION_LIMITS_USD.stopSpace).toBeLessThanOrEqual(0.05);
});
