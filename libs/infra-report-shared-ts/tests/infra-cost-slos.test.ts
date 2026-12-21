import { describe, expect, test } from 'bun:test';
import {
  compareWorkloads,
  compositeMauUsage,
} from '../src/infra-cost-benchmarks';
import {
  OPERATION_COST_FLOORS,
  summarizeCostFloorGap,
} from '../src/infra-cost-floor';
import {
  buildCostAttributionWaterfall,
  buildScaleForecast,
  FORECAST_MAU_TIERS,
} from '../src/infra-cost-forecast';
import {
  COST_MODEL_VERSION,
  estimateVariableUnitCost,
} from '../src/infra-cost-model';
import {
  COST_SLO_BUDGETS,
  DOCUMENTED_BUDGET_EXCEPTIONS,
  evaluateCostSlos,
  verifyCostRatchet,
} from '../src/infra-cost-slos';

describe('Cost Efficiency SLOs and Ratchet Gates', () => {
  test('every financial, resource, and architectural cost SLO passes', () => {
    const results = evaluateCostSlos();
    expect(results.length).toBeGreaterThanOrEqual(19);
    expect(results.filter((r) => !r.passed)).toEqual([]);
  });

  test('post-optimization variable cost per MAU drops >99.8% and stays below $0.0001', () => {
    const beforeMau = estimateVariableUnitCost(compositeMauUsage('before'));
    const afterMau = estimateVariableUnitCost(compositeMauUsage('after'));
    expect(afterMau.totalVariableUsd).toBeLessThan(
      COST_SLO_BUDGETS.financial.maxVariableUsdPerMau
    );
    expect(afterMau.totalVariableUsd).toBeLessThan(
      beforeMau.totalVariableUsd * 0.002
    );
  });

  test('cost ratchet rejects regressions across all 12 standardized workloads', () => {
    const ratchet = verifyCostRatchet();
    expect(ratchet.length).toBeGreaterThanOrEqual(12);
    expect(ratchet.filter((r) => !r.passed)).toEqual([]);
  });

  test('narrow exceptions are strictly bounded and attributable', () => {
    for (const exc of DOCUMENTED_BUDGET_EXCEPTIONS) {
      expect(exc.owner.length).toBeGreaterThan(0);
      expect(exc.reason.length).toBeGreaterThan(20);
      expect(exc.verificationTest.length).toBeGreaterThan(0);
      expect(exc.reviewByIso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(exc.maxPlanetScaleQueriesPerMove).toBeLessThanOrEqual(6);
    }
  });
});

describe('Cost Floor, Attribution Waterfall and Scale Forecasts', () => {
  test('every standardized workload is cheaper or equal after optimization', () => {
    const comparisons = compareWorkloads();
    expect(comparisons.length).toBeGreaterThanOrEqual(12);
    for (const item of comparisons) {
      expect(item.afterCost.totalVariableUsd).toBeLessThanOrEqual(
        item.beforeCost.totalVariableUsd
      );
    }
  });

  test('cost floor covers all 15 fundamental operations', () => {
    expect(OPERATION_COST_FLOORS.length).toBe(15);
    const summary = summarizeCostFloorGap();
    expect(summary.totalFloorUsd).toBeGreaterThan(0);
    expect(summary.totalCurrentUsd).toBeGreaterThanOrEqual(
      summary.totalFloorUsd
    );
  });

  test('cost attribution waterfall separates real resource savings from pricing corrections', () => {
    const waterfall = buildCostAttributionWaterfall();
    expect(waterfall.steps.length).toBe(6);
    const sumDeltas = waterfall.steps.reduce(
      (sum, step) => sum + step.deltaUsdPerMau,
      0
    );
    expect(sumDeltas).toBeCloseTo(waterfall.totalSavingsUsdPerMau, 6);
    expect(waterfall.resourceReductionSharePct).toBeGreaterThan(99.8);
    expect(waterfall.pricingCorrectionSharePct).toBeGreaterThan(0);
    expect(waterfall.pricingCorrectionSharePct).toBeLessThan(0.2);
  });

  test('scaling forecast stays under $12/mo at 100k MAU and under $110/mo at 1M MAU with >=99.9% margin', () => {
    const afterForecast = buildScaleForecast('after', FORECAST_MAU_TIERS);
    expect(afterForecast.map((r) => r.mau)).toEqual([...FORECAST_MAU_TIERS]);
    const at100k = afterForecast.find((r) => r.mau === 100_000);
    const at1m = afterForecast.find((r) => r.mau === 1_000_000);
    const at10m = afterForecast.find((r) => r.mau === 10_000_000);
    expect(at100k?.planetScaleTier).toBe('PS_DEV_AWS_ARM');
    expect(at100k?.totalMonthlyUsd).toBeLessThanOrEqual(12);
    expect(at1m?.totalMonthlyUsd).toBeLessThanOrEqual(110);
    expect(at100k?.grossMarginPctAtConservativeArpu).toBeGreaterThanOrEqual(
      99.9
    );
    expect(at1m?.grossMarginPctAtConservativeArpu).toBeGreaterThanOrEqual(99.9);
    expect(at10m?.grossMarginPctAtConservativeArpu).toBeGreaterThanOrEqual(
      99.9
    );
  });

  test('cost model is explicitly versioned', () => {
    expect(COST_MODEL_VERSION).toMatch(/^\d{4}-\d{2}-v\d+$/);
  });
});
