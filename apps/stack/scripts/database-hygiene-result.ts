#!/usr/bin/env bun

// @io-wall-ok process environment

import { wallClock } from '@platform/clock-shared/wall';
import { otlpGaugeRequest } from '@platform/observability-shared/otlp-gauge';
import { DATABASE_HYGIENE_CHECK } from '@product/infra-observability-server/slo-indicators';
import {
  type RecordedCheck,
  SYNTHETIC_CHECK_DIMENSION,
  SYNTHETIC_CHECK_METRIC,
  SYNTHETIC_SERVICE_NAME,
} from '@product/infra-observability-server/synthetic-checks';
import { LOCAL_SECRETS_ENV, secretsEnv } from '@product/infra-shared/envs';
import { recordMetrics } from './telemetry-archive-record';

type RuntimeCheckResult = {
  readonly passed: boolean;
  readonly environment: string;
  readonly atMs: number;
  readonly version: string;
};

export function runtimeCheckRequest(
  check: RecordedCheck,
  input: RuntimeCheckResult
): unknown {
  return otlpGaugeRequest({
    contract: SYNTHETIC_CHECK_METRIC,
    service: { name: SYNTHETIC_SERVICE_NAME, version: input.version },
    environment: input.environment,
    atMs: input.atMs,
    readings: [
      {
        attributes: { [SYNTHETIC_CHECK_DIMENSION]: check },
        value: input.passed ? 1 : 0,
      },
    ],
  });
}

export function databaseHygieneRequest(input: RuntimeCheckResult): unknown {
  return runtimeCheckRequest(DATABASE_HYGIENE_CHECK, input);
}

function flagValue(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? undefined : argv[index + 1];
}

function parsePassedFlag(argv: readonly string[]): boolean {
  const hasPassed = argv.includes('--passed');
  const hasFailed = argv.includes('--failed');
  if (!hasPassed && !hasFailed) {
    throw new Error('database-hygiene-result: pass --passed or --failed');
  }
  if (hasFailed) return false;
  const rawPassed = flagValue(argv, 'passed');
  if (rawPassed === 'false') return false;
  return (
    rawPassed === undefined ||
    rawPassed.startsWith('--') ||
    rawPassed === 'true'
  );
}

export function parseDatabaseHygieneArgs(
  argv: readonly string[],
  defaultEnv = LOCAL_SECRETS_ENV
): {
  readonly environment: string;
  readonly passed: boolean;
} {
  const rawEnv = flagValue(argv, 'env')?.trim() || defaultEnv;
  return {
    environment: secretsEnv(rawEnv).env,
    passed: parsePassedFlag(argv),
  };
}

if (import.meta.main) {
  const defaultEnv = process.env['SECRETS_ENV']?.trim() || LOCAL_SECRETS_ENV;
  const { environment, passed } = parseDatabaseHygieneArgs(
    process.argv.slice(2),
    defaultEnv
  );
  const body = JSON.stringify(
    databaseHygieneRequest({
      passed,
      environment,
      atMs: wallClock.now(),
      version: process.env['GITHUB_SHA']?.trim() || 'manual',
    })
  );
  const outcome = await recordMetrics({ body, environment });
  if (!outcome.recorded) {
    throw new Error(
      `database-hygiene-result: not recorded in ${environment}: ${outcome.reason}`
    );
  }
  process.stdout.write(
    `database-hygiene-result: ${passed ? 'passed' : 'failed'} recorded in ${environment}\n`
  );
}
