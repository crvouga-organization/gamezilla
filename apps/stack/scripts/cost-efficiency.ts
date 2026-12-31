#!/usr/bin/env bun

// @io-wall-ok process environment

import { present } from '@platform/assert-shared/present';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ProductionUsage } from '@product/infra-cost-shared/infra-cost-assumptions';
import {
  projectFromProduction,
  readAssumptions,
  TARGET_USD_PER_MILLION_MATCHES,
} from '@product/infra-cost-shared/infra-cost-projection';
import {
  judgeMeasuredCost,
  type MeasuredCost,
} from '@product/infra-cost-shared/infra-cost-usage';
import { COST_EFFICIENCY_CHECK } from '@product/infra-observability-server/slo-indicators';
import { ENV_FILES } from '@product/infra-shared/envs';
import { envResourceNames } from '@product/infra-shared/naming';
import {
  type CloudflareUsageReport,
  lastCompleteDays,
  namespaceUsageReport,
  readCloudflareUsageReport,
} from './cloudflare-usage';
import { runtimeCheckRequest } from './database-hygiene-result';
import { recordMetrics } from './telemetry-archive-record';

const REQUEST_TIMEOUT_MS = 30_000;
const PRODUCTION = 'prd';

function amount(value: number): string {
  return String(Math.round(value * 1_000) / 1_000);
}

export function costReport(cost: MeasuredCost): string {
  return [
    `### Measured infrastructure cost: ${cost.passed ? 'within budget' : 'OVER BUDGET'}`,
    '',
    `Fixed plans $${cost.fixedUsd.toFixed(2)} a month; projected overage $${cost.overageUsd.toFixed(2)} a month.`,
    '',
    '| Check | Measured | Limit | Result |',
    '| --- | --- | --- | --- |',
    ...cost.checks.map(
      (check) =>
        `| ${check.name} | ${amount(check.value)} | ${amount(check.limit)} | ${check.passed ? 'pass' : 'FAIL'} |`
    ),
    '',
  ].join('\n');
}

export function projectionReport(production: ProductionUsage): string {
  if (production.days === 0) return '';
  const usd = (value: number) => `$${value.toFixed(0)}`;
  const rate = (value: number) => `$${value.toFixed(2)}`;
  return [
    '### Projected monthly cost with more people',
    '',
    `Eight in ten draws of the assumptions fall in the likely range. Target: ${rate(TARGET_USD_PER_MILLION_MATCHES)}/M matches (public prices without free allowances, 0% guests).`,
    '',
    '| Monthly people | Middle | Likely range | Every guess best to worst | $/M matches (likely range) |',
    '| --- | --- | --- | --- | --- |',
    ...projectFromProduction(production).map(
      (range) =>
        `| ${range.mau.toLocaleString('en-US')} | ${usd(range.middleUsd)} | ${usd(range.likelyLowUsd)} to ${usd(range.likelyHighUsd)} | ${usd(range.bestUsd)} to ${usd(range.worstUsd)} | ${rate(range.matchCost.expectedUsdPerMillion)} (${rate(range.matchCost.likelyLowUsdPerMillion)} to ${rate(range.matchCost.likelyHighUsdPerMillion)}, ${range.matchCost.ratioToTarget.toFixed(2)}x target) |`
    ),
    '',
    '| Assumption production can check | Measured | Range we assume | Result |',
    '| --- | --- | --- | --- |',
    ...readAssumptions(production).map(
      ({ label, measured, assumption, withinRange }) =>
        `| ${label} | ${amount(measured)} | ${amount(assumption.low)} to ${amount(assumption.high)} | ${withinRange ? 'holds' : 'UPDATE THE MODEL'} |`
    ),
    '',
  ].join('\n');
}

function required(name: string): string {
  const value = process.env[name]?.trim() ?? '';
  if (value === '') throw new Error(`cost-efficiency: ${name} is not set`);
  return value;
}

export function dailyCostOutput(
  window: { readonly from: string; readonly to: string },
  report: CloudflareUsageReport,
  cost: MeasuredCost
): string {
  const namespaces = namespaceUsageReport(report.namespaces);
  return `${costReport(cost)}\n${namespaces === '' ? '' : `${namespaces}\n`}${projectionReport(report.usage)}\n${window.from} to ${window.to}: ${JSON.stringify(report.usage)}\n`;
}

async function measure(
  fetch: ReturnType<typeof createDeadlineFetch>
): Promise<boolean> {
  try {
    const names = envResourceNames(
      present(ENV_FILES[PRODUCTION], 'production environment')
    );
    const window = lastCompleteDays(wallClock.now());
    const report = await readCloudflareUsageReport({
      fetch,
      accountId: required('CLOUDFLARE_ACCOUNT_ID'),
      token: required('CLOUDFLARE_ANALYTICS_TOKEN'),
      script: names.worker,
      bucket: names.bucket,
      database: required('HYPERDRIVE_ID'),
      window,
    });
    const cost = judgeMeasuredCost(report.usage);
    process.stdout.write(dailyCostOutput(window, report, cost));
    return cost.passed;
  } catch (cause) {
    process.stdout.write(
      `### Infrastructure cost could not be measured\n\n${cause instanceof Error ? cause.message : String(cause)}\n`
    );
    return false;
  }
}

if (import.meta.main) {
  const fetch = createDeadlineFetch({
    fetch: createGlobalHttpClient().fetch,
    timers: wallTimers,
    timeoutMs: REQUEST_TIMEOUT_MS,
  });
  const passed = await measure(fetch);
  if (!process.argv.includes('--dry-run')) {
    const outcome = await recordMetrics({
      environment: PRODUCTION,
      body: JSON.stringify(
        runtimeCheckRequest(COST_EFFICIENCY_CHECK, {
          passed,
          environment: PRODUCTION,
          atMs: wallClock.now(),
          version: process.env['GITHUB_SHA']?.trim() || 'manual',
        })
      ),
    });
    if (!outcome.recorded)
      throw new Error(`cost-efficiency: not recorded: ${outcome.reason}`);
  }
  if (!passed) process.exitCode = 1;
}
