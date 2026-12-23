#!/usr/bin/env bun
// @io-wall-ok process environment

import { LOCAL_SECRETS_ENV, secretsEnv } from '@libs/infra-shared-ts/envs';
import { DATABASE_HYGIENE_CHECK } from '@libs/observability-server-ts/slo-indicators';
import {
  SYNTHETIC_CHECK_DIMENSION,
  SYNTHETIC_CHECK_METRIC,
  SYNTHETIC_SERVICE_NAME,
} from '@libs/observability-server-ts/synthetic-checks';
import { exportSecretsMapLive } from '@libs/secrets-server-ts/secrets-io';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createDeadlineFetch } from '@pkgs/http-client-shared-ts/deadline-fetch';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { otlpGaugeRequest } from '@pkgs/observability-root-shared-ts/otlp-gauge';
import { sendMetrics } from './health-check-results';

const SEND_TIMEOUT_MS = 10_000;

export function databaseHygieneRequest(input: {
  readonly passed: boolean;
  readonly environment: string;
  readonly atMs: number;
  readonly version: string;
}): unknown {
  return otlpGaugeRequest({
    contract: SYNTHETIC_CHECK_METRIC,
    service: { name: SYNTHETIC_SERVICE_NAME, version: input.version },
    environment: input.environment,
    atMs: input.atMs,
    readings: [
      {
        attributes: { [SYNTHETIC_CHECK_DIMENSION]: DATABASE_HYGIENE_CHECK },
        value: input.passed ? 1 : 0,
      },
    ],
  });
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

function nonEmptyOr(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed !== undefined && trimmed.length > 0 ? trimmed : fallback;
}

export function parseDatabaseHygieneArgs(
  argv: readonly string[],
  defaultEnv = LOCAL_SECRETS_ENV
): {
  readonly environment: string;
  readonly passed: boolean;
} {
  const rawEnv = nonEmptyOr(flagValue(argv, 'env'), defaultEnv);
  return {
    environment: secretsEnv(rawEnv).env,
    passed: parsePassedFlag(argv),
  };
}

function envSecretsFromProcess(): ReadonlyMap<string, string> | undefined {
  const url = process.env['OBSERVABILITY_COLLECTOR_URL']?.trim() ?? '';
  const token = process.env['OBSERVABILITY_COLLECTOR_TOKEN']?.trim() ?? '';
  const user = process.env['OBSERVABILITY_COLLECTOR_USER']?.trim() ?? '';
  if (url === '' || token === '') return undefined;
  return new Map([
    ['OBSERVABILITY_COLLECTOR_URL', url],
    ['OBSERVABILITY_COLLECTOR_USER', user],
    ['OBSERVABILITY_COLLECTOR_TOKEN', token],
  ]);
}

if (import.meta.main) {
  const defaultEnv = nonEmptyOr(process.env['SECRETS_ENV'], LOCAL_SECRETS_ENV);
  const { environment, passed } = parseDatabaseHygieneArgs(
    process.argv.slice(2),
    defaultEnv
  );
  const body = JSON.stringify(
    databaseHygieneRequest({
      passed,
      environment,
      atMs: wallClock.now(),
      version: nonEmptyOr(process.env['GITHUB_SHA'], 'manual'),
    })
  );
  const http = createGlobalHttpClient();
  const secrets =
    envSecretsFromProcess() ?? (await exportSecretsMapLive(environment));
  const outcome = await sendMetrics({
    body,
    secrets,
    fetch: createDeadlineFetch({
      fetch: http.fetch,
      timers: wallTimers,
      timeoutMs: SEND_TIMEOUT_MS,
    }),
  });
  if (!outcome.recorded) {
    throw new Error(
      `database-hygiene-result: not recorded in ${environment}: ${outcome.reason}`
    );
  }
  process.stdout.write(
    `database-hygiene-result: ${passed ? 'passed' : 'failed'} recorded in ${environment}\n`
  );
}
