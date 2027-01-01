#!/usr/bin/env bun

// @io-wall-ok process environment

import { present } from '@platform/assert-shared/present';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { HttpFetch } from '@platform/http-client-shared/types';
import {
  type HourlyCost,
  judgeHourlyCost,
  judgePlanetScaleCost,
  type PlanetScaleCost,
} from '@product/infra-cost-shared/infra-cost-usage';
import { ENV_FILES } from '@product/infra-shared/envs';
import { envResourceNames } from '@product/infra-shared/naming';
import {
  lastCompleteHour,
  readCloudflareHourlyUsage,
  type UsageWindow,
} from './cloudflare-usage';
import {
  type PlanetScaleInvoiceSummary,
  parsePlanetScaleOrganization,
  readPlanetScaleInvoicesReport,
  redactSecrets,
} from './planetscale-usage';

const REQUEST_TIMEOUT_MS = 30_000;
const PRODUCTION = 'prd';
type Env = Readonly<Record<string, string | undefined>>;
type HourlyCostAlertIo = {
  readonly fetch: HttpFetch;
  readonly nowMs: () => number;
  readonly env: Env;
  readonly write: (text: string) => void;
};
export type PlanetScaleCostSection = {
  readonly cost: PlanetScaleCost;
  readonly latestInvoice: PlanetScaleInvoiceSummary | null;
};

function amount(value: number): string {
  return String(Math.round(value * 1_000) / 1_000);
}

function planetScaleLines(
  planetScale: PlanetScaleCostSection | undefined
): readonly string[] {
  if (planetScale?.latestInvoice == null) return [];
  const latest = planetScale.latestInvoice;
  const state = latest.overdue ? 'overdue' : latest.paid ? 'paid' : 'unpaid';
  return [
    `Latest PlanetScale invoice: \`${latest.billingPeriodStart}\` to \`${latest.billingPeriodEnd}\`, $${latest.totalUsd.toFixed(2)} (${state}).`,
    '',
  ];
}

export function hourlyCostReport(
  cost: HourlyCost,
  window: UsageWindow,
  planetScale?: PlanetScaleCostSection
): string {
  const passed = cost.passed && (planetScale?.cost.passed ?? true);
  const verdict = passed ? 'within budget' : 'SPIKE DETECTED';
  const monthly = cost.projectedMonthlyOverageUsd.toFixed(2);
  const hourly = cost.hourlyOverageRunRateUsd.toFixed(4);
  const checks = [...cost.checks, ...(planetScale?.cost.checks ?? [])];
  return [
    `### Hourly infrastructure cost: ${verdict}`,
    '',
    `Window: \`${window.from}\` to \`${window.to}\` (UTC). Projected monthly overage run-rate: $${monthly} ($${hourly}/hr).`,
    '',
    ...planetScaleLines(planetScale),
    '| Check | Measured | Limit | Result |',
    '| --- | --- | --- | --- |',
    ...checks.map(
      (check) =>
        `| ${check.name} | ${amount(check.value)} | ${amount(check.limit)} | ${check.passed ? 'pass' : 'FAIL'} |`
    ),
    '',
  ].join('\n');
}

function required(env: Env, name: string): string {
  const value = env[name]?.trim() ?? '';
  if (value === '') throw new Error(`hourly-cost-alert: ${name} is not set`);
  return value;
}

export async function runHourlyCostAlert(
  io: HourlyCostAlertIo
): Promise<number> {
  const secrets = [
    io.env['CLOUDFLARE_ANALYTICS_TOKEN'] ?? '',
    io.env['PLANETSCALE_SERVICE_TOKEN_ID'] ?? '',
    io.env['PLANETSCALE_SERVICE_TOKEN'] ?? '',
  ];
  try {
    const names = envResourceNames(
      present(ENV_FILES[PRODUCTION], 'production environment')
    );
    const nowMs = io.nowMs();
    const window = lastCompleteHour(nowMs);
    const usage = await readCloudflareHourlyUsage({
      fetch: io.fetch,
      accountId: required(io.env, 'CLOUDFLARE_ACCOUNT_ID'),
      token: required(io.env, 'CLOUDFLARE_ANALYTICS_TOKEN'),
      script: names.worker,
      bucket: names.bucket,
      database: required(io.env, 'HYPERDRIVE_ID'),
      window,
    });
    const planetScaleReport = await readPlanetScaleInvoicesReport({
      fetch: io.fetch,
      organization: parsePlanetScaleOrganization(io.env),
      tokenId: required(io.env, 'PLANETSCALE_SERVICE_TOKEN_ID'),
      token: required(io.env, 'PLANETSCALE_SERVICE_TOKEN'),
      nowMs,
    });
    const cost = judgeHourlyCost(usage);
    const planetScale: PlanetScaleCostSection = {
      cost: judgePlanetScaleCost(planetScaleReport.usage),
      latestInvoice: planetScaleReport.latestInvoice,
    };
    const report = hourlyCostReport(cost, window, planetScale);
    const summary = redactSecrets(
      `${report}\n${window.from} to ${window.to}: ${JSON.stringify(usage)}\nPlanetScale invoices: ${JSON.stringify(planetScaleReport.usage)}\n`,
      secrets
    );
    io.write(summary);
    return cost.passed && planetScale.cost.passed ? 0 : 1;
  } catch (cause) {
    const raw = cause instanceof Error ? cause.message : String(cause);
    const message = redactSecrets(raw, secrets);
    io.write(
      `### Hourly infrastructure cost could not be measured\n\n${message}\n`
    );
    return 1;
  }
}

if (import.meta.main) {
  const outcome = await runHourlyCostAlert({
    fetch: createDeadlineFetch({
      fetch: createGlobalHttpClient().fetch,
      timers: wallTimers,
      timeoutMs: REQUEST_TIMEOUT_MS,
    }),
    nowMs: () => wallClock.now(),
    env: process.env,
    write: (text) => {
      process.stdout.write(text);
    },
  });
  process.exitCode = outcome;
}
