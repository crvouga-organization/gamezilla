#!/usr/bin/env bun
// @io-wall-ok process environment

import {
  judgeMeasuredCost,
  type MeasuredCost,
} from '@libs/infra-cost-shared-ts/infra-cost-usage';
import { ENV_FILES } from '@libs/infra-shared-ts/envs';
import { envResourceNames } from '@libs/infra-shared-ts/naming';
import { COST_EFFICIENCY_CHECK } from '@libs/observability-server-ts/slo-indicators';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createDeadlineFetch } from '@pkgs/http-client-shared-ts/deadline-fetch';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { lastCompleteDays, readCloudflareUsage } from './cloudflare-usage';
import { runtimeCheckRequest } from './database-hygiene-result';
import { sendMetrics } from './health-check-results';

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

function required(name: string): string {
  const value = process.env[name]?.trim() ?? '';
  if (value === '') throw new Error(`cost-efficiency: ${name} is not set`);
  return value;
}

async function measure(
  fetch: ReturnType<typeof createDeadlineFetch>
): Promise<boolean> {
  try {
    const names = envResourceNames(
      present(ENV_FILES[PRODUCTION], 'production environment')
    );
    const window = lastCompleteDays(wallClock.now());
    const usage = await readCloudflareUsage({
      fetch,
      accountId: required('CLOUDFLARE_ACCOUNT_ID'),
      token: required('CLOUDFLARE_ANALYTICS_TOKEN'),
      script: names.worker,
      bucket: names.bucket,
      database: required('HYPERDRIVE_ID'),
      window,
    });
    const cost = judgeMeasuredCost(usage);
    process.stdout.write(
      `${costReport(cost)}\n${window.from} to ${window.to}: ${JSON.stringify(usage)}\n`
    );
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
    const outcome = await sendMetrics({
      body: JSON.stringify(
        runtimeCheckRequest(COST_EFFICIENCY_CHECK, {
          passed,
          environment: PRODUCTION,
          atMs: wallClock.now(),
          version: process.env['GITHUB_SHA']?.trim() || 'manual',
        })
      ),
      secrets: new Map(
        Object.entries(process.env).flatMap(([name, value]) =>
          value === undefined ? [] : [[name, value] as const]
        )
      ),
      fetch,
    });
    if (!outcome.recorded)
      throw new Error(`cost-efficiency: not recorded: ${outcome.reason}`);
  }
  if (!passed) process.exitCode = 1;
}
