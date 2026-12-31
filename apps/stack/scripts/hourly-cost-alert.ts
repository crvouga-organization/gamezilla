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
} from '@product/infra-cost-shared/infra-cost-usage';
import { ENV_FILES } from '@product/infra-shared/envs';
import { envResourceNames } from '@product/infra-shared/naming';
import {
  lastCompleteHour,
  readCloudflareHourlyUsage,
  type UsageWindow,
} from './cloudflare-usage';

const REQUEST_TIMEOUT_MS = 30_000;
const PRODUCTION = 'prd';
type Env = Readonly<Record<string, string | undefined>>;
type HourlyCostAlertIo = {
  readonly fetch: HttpFetch;
  readonly nowMs: () => number;
  readonly env: Env;
  readonly write: (text: string) => void;
};

function amount(value: number): string {
  return String(Math.round(value * 1_000) / 1_000);
}

export function hourlyCostReport(
  cost: HourlyCost,
  window: UsageWindow
): string {
  const verdict = cost.passed ? 'within budget' : 'SPIKE DETECTED';
  const monthly = cost.projectedMonthlyOverageUsd.toFixed(2);
  const hourly = cost.hourlyOverageRunRateUsd.toFixed(4);
  return [
    `### Hourly infrastructure cost: ${verdict}`,
    '',
    `Window: \`${window.from}\` to \`${window.to}\` (UTC). Projected monthly overage run-rate: $${monthly} ($${hourly}/hr).`,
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

function required(env: Env, name: string): string {
  const value = env[name]?.trim() ?? '';
  if (value === '') throw new Error(`hourly-cost-alert: ${name} is not set`);
  return value;
}

export async function runHourlyCostAlert(
  io: HourlyCostAlertIo
): Promise<number> {
  try {
    const names = envResourceNames(
      present(ENV_FILES[PRODUCTION], 'production environment')
    );
    const window = lastCompleteHour(io.nowMs());
    const usage = await readCloudflareHourlyUsage({
      fetch: io.fetch,
      accountId: required(io.env, 'CLOUDFLARE_ACCOUNT_ID'),
      token: required(io.env, 'CLOUDFLARE_ANALYTICS_TOKEN'),
      script: names.worker,
      bucket: names.bucket,
      database: required(io.env, 'HYPERDRIVE_ID'),
      window,
    });
    const cost = judgeHourlyCost(usage);
    io.write(
      `${hourlyCostReport(cost, window)}\n${window.from} to ${window.to}: ${JSON.stringify(usage)}\n`
    );
    return cost.passed ? 0 : 1;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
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
