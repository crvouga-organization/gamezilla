#!/usr/bin/env bun

// @io-wall-ok filesystem

import { COST_MODEL_VERSION } from '@product/infra-cost-shared/infra-cost-model';
import { actionPrices } from '@product/infra-cost-shared/infra-cost-prices';
import {
  costSensitivity,
  projectCosts,
  TARGET_USD_PER_MILLION_MATCHES,
} from '@product/infra-cost-shared/infra-cost-projection';
import { costLimits } from '@product/infra-cost-shared/infra-cost-slos';

const PLANNED_PEOPLE = 1_000_000;
const DECIMALS = 9;
const SHOWN_LINES = 5;

export const COST_REPORT_FILE = 'apps/review-console/src/cost-report.json';

export function costReportData(): string {
  const report = {
    version: COST_MODEL_VERSION,
    plannedPeople: PLANNED_PEOPLE,
    targetUsdPerMillionMatches: TARGET_USD_PER_MILLION_MATCHES,
    ranges: projectCosts().map(({ likeliest, ...range }) => ({
      ...range,
      plannedUsd: likeliest.bill.totalUsd,
      databaseFits: likeliest.database.fits,
      threeNodesExtraUsd: likeliest.threeNodesExtraUsd,
      lines: likeliest.bill.lines
        .filter((line) => line.usd > 0)
        .toSorted((a, b) => b.usd - a.usd)
        .slice(0, SHOWN_LINES)
        .map(({ name, usd }) => ({ name, usd })),
    })),
    assumptions: costSensitivity(PLANNED_PEOPLE).map(
      ({ assumption, ...line }) => ({ ...line, ...assumption })
    ),
    limits: costLimits(),
    actions: actionPrices(),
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
