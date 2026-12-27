#!/usr/bin/env bun

// @io-wall-ok process environment

import { wallClock } from '@platform/clock-shared/wall';
import {
  evaluateDbHygiene,
  formatDbHygieneReport,
  PERFORMANCE_DB_HYGIENE_THRESHOLDS,
} from '@platform/observability-cli-shared/db-hygiene';
import { DATABASE_PERFORMANCE_CHECK } from '@product/infra-observability-server/synthetic-checks';
import { LOCAL_SECRETS_ENV } from '@product/infra-shared/envs';
import {
  openProductionDbHygieneSession,
  queryProductionDbHygiene,
} from '@product/observability-cli-server/health-db-hygiene';
import { healthDbHygieneTimers } from '@product/observability-cli-server/health-db-hygiene-timers';
import { runtimeCheckRequest } from './database-hygiene-result';
import { recordMetrics } from './telemetry-archive-record';

type RuntimeCheckResult = {
  readonly passed: boolean;
  readonly environment: string;
  readonly atMs: number;
  readonly version: string;
};

export function databasePerformanceRequest(input: RuntimeCheckResult): unknown {
  return runtimeCheckRequest(DATABASE_PERFORMANCE_CHECK, input);
}

async function measure(): Promise<boolean> {
  const connectionString = process.env['OBS_READONLY_DATABASE_URL']?.trim();
  if (connectionString === undefined || connectionString.length === 0) {
    process.stderr.write(
      'database-performance: OBS_READONLY_DATABASE_URL is not set; cannot verify database performance.\n'
    );
    return false;
  }
  const schema = process.env['OBS_DATABASE_SCHEMA'] ?? 'public';
  const snapshot = await queryProductionDbHygiene({
    openSession: () => openProductionDbHygieneSession(connectionString, schema),
    timers: healthDbHygieneTimers,
  });
  const report = evaluateDbHygiene(snapshot, PERFORMANCE_DB_HYGIENE_THRESHOLDS);
  process.stdout.write(`${formatDbHygieneReport(report)}\n`);
  return report.ok;
}

if (import.meta.main) {
  const environment = process.env['SECRETS_ENV']?.trim() || LOCAL_SECRETS_ENV;
  let passed = false;
  try {
    passed = await measure();
  } catch (error: unknown) {
    process.stderr.write(
      `database-performance: check could not run: ${
        error instanceof Error ? error.message : String(error)
      }\n`
    );
  }
  const outcome = await recordMetrics({
    environment,
    body: JSON.stringify(
      databasePerformanceRequest({
        passed,
        environment,
        atMs: wallClock.now(),
        version: process.env['GITHUB_SHA']?.trim() || 'manual',
      })
    ),
  });
  if (!outcome.recorded)
    throw new Error(
      `database-performance: not recorded in ${environment}: ${outcome.reason}`
    );
  if (!passed) process.exitCode = 1;
}
