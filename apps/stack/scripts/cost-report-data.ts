#!/usr/bin/env bun

// @io-wall-ok filesystem

import { OPERATION_COST_FLOORS } from '@product/infra-cost-shared/infra-cost-floor';
import {
  buildCostAttributionWaterfall,
  costLines,
} from '@product/infra-cost-shared/infra-cost-forecast';
import {
  COST_MODEL_VERSION,
  estimateVariableUnitCost,
} from '@product/infra-cost-shared/infra-cost-model';
import {
  costSensitivity,
  projectCosts,
} from '@product/infra-cost-shared/infra-cost-projection';
import { evaluateCostSlos } from '@product/infra-cost-shared/infra-cost-slos';

const PLANNED_PEOPLE = 1_000_000;
const DECIMALS = 9;
const SHOWN_LINES = 4;

export const COST_REPORT_FILE = 'apps/review-console/src/cost-report.json';

export function costReportData(): string {
  const report = {
    version: COST_MODEL_VERSION,
    plannedPeople: PLANNED_PEOPLE,
    ranges: projectCosts().map(({ likeliest, ...range }) => ({
      ...range,
      databaseFits: likeliest.databaseFits,
      lines: costLines(likeliest.breakdown)
        .filter((line) => line.usd > 0)
        .slice(0, SHOWN_LINES),
    })),
    assumptions: costSensitivity(PLANNED_PEOPLE).map(
      ({ assumption, ...line }) => ({ ...line, ...assumption })
    ),
    slos: evaluateCostSlos(),
    waterfall: buildCostAttributionWaterfall(),
    floor: OPERATION_COST_FLOORS.map((row) => ({
      id: row.id,
      operation: row.operation,
      limitingFactor: row.limitingFactor,
      floorUsd: estimateVariableUnitCost(row.irreducibleFloor).totalVariableUsd,
      currentUsd: estimateVariableUnitCost(row.currentMeasured)
        .totalVariableUsd,
    })),
  };
  return JSON.stringify(
    report,
    (_key, value: unknown) =>
      typeof value === 'number' ? Number(value.toFixed(DECIMALS)) : value,
    2
  );
}

if (import.meta.main) {
  await Bun.write(
    new URL(`../../../${COST_REPORT_FILE}`, import.meta.url),
    `${costReportData()}\n`
  );
}
