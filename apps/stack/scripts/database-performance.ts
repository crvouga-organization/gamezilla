#!/usr/bin/env bun

// @io-wall-ok process environment

import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { readUtf8, writeUtf8 } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import {
  evaluateDbHygiene,
  formatDbHygieneReport,
  PERFORMANCE_DB_HYGIENE_THRESHOLDS,
  type StatementHygieneRow,
} from '@platform/observability-cli-shared/db-hygiene';
import { snapshotWithRecentStatements } from '@platform/observability-cli-shared/db-physical-hygiene';
import {
  missingTelemetryArchiveSettings,
  telemetryArchiveStore,
} from '@product/app-root-server/telemetry-archive-store';
import { DATABASE_PERFORMANCE_CHECK } from '@product/infra-observability-server/slo-indicators';
import { LOCAL_SECRETS_ENV } from '@product/infra-shared/envs';
import {
  openProductionDbHygieneSession,
  queryProductionDbHygiene,
} from '@product/observability-cli-server/health-db-hygiene';
import { healthDbHygieneTimers } from '@product/observability-cli-server/health-db-hygiene-timers';
import { runtimeCheckRequest } from './database-hygiene-result';
import {
  isJsonRecord,
  requireArray,
  requireNumber,
  requireString,
} from './json-shape';
import { recordMetrics } from './telemetry-archive-record';

type RuntimeCheckResult = {
  readonly passed: boolean;
  readonly environment: string;
  readonly atMs: number;
  readonly version: string;
};

const SNAPSHOT_VERSION = 1;

export function databasePerformanceRequest(input: RuntimeCheckResult): unknown {
  return runtimeCheckRequest(DATABASE_PERFORMANCE_CHECK, input);
}

export function statementStatsKey(environment: string): string {
  return `database-performance/${environment}/statement-stats.json`;
}

function parseStatement(value: unknown): StatementHygieneRow {
  if (!isJsonRecord(value))
    throw new Error('statement stats row must be an object');
  const role = value['role_id'];
  return {
    query_id: requireString(value['query_id'], 'query_id'),
    ...(role === undefined ? {} : { role_id: requireString(role, 'role_id') }),
    query: requireString(value['query'], 'query'),
    calls: requireNumber(value['calls'], 'calls'),
    total_exec_ms: requireNumber(value['total_exec_ms'], 'total_exec_ms'),
    mean_exec_ms: requireNumber(value['mean_exec_ms'], 'mean_exec_ms'),
    rows: requireNumber(value['rows'], 'rows'),
  };
}

export function parseStatementStatsSnapshot(
  text: string
): readonly StatementHygieneRow[] {
  const parsed: unknown = JSON.parse(text);
  if (!isJsonRecord(parsed))
    throw new Error('statement stats snapshot must be an object');
  if (parsed['version'] !== SNAPSHOT_VERSION)
    throw new Error('statement stats snapshot version must match');
  return requireArray(parsed['statements'], 'statements').map(parseStatement);
}

export function encodeStatementStatsSnapshot(
  statements: readonly StatementHygieneRow[]
): string {
  return JSON.stringify({
    version: SNAPSHOT_VERSION,
    statements: statements.map((row) => ({
      query_id: row.query_id,
      role_id: row.role_id,
      query: row.query,
      calls: Number(row.calls),
      total_exec_ms: Number(row.total_exec_ms),
      mean_exec_ms: Number(row.mean_exec_ms),
      rows: Number(row.rows),
    })),
  });
}

async function loadStatementStatsSnapshot(
  store: ObjectStore,
  environment: string
): Promise<readonly StatementHygieneRow[] | null> {
  const text = await readUtf8(store, statementStatsKey(environment));
  if (text === null) return null;
  return parseStatementStatsSnapshot(text);
}

async function saveStatementStatsSnapshot(
  store: ObjectStore,
  environment: string,
  statements: readonly StatementHygieneRow[]
): Promise<void> {
  await writeUtf8(
    store,
    statementStatsKey(environment),
    encodeStatementStatsSnapshot(statements),
    'application/json'
  );
}

function performanceStore() {
  const missing = missingTelemetryArchiveSettings(process.env);
  const store = telemetryArchiveStore(process.env, {
    fetch: createDeadlineFetch({
      fetch: createGlobalHttpClient().fetch,
      timers: wallTimers,
      timeoutMs: 15_000,
    }),
  });
  if (missing.length > 0 || store === null) {
    throw new Error(
      `database-performance: ${missing.join(', ')} must be set for the statement stats snapshot`
    );
  }
  return store;
}

async function measure(environment: string): Promise<boolean> {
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
  const store = performanceStore();
  const previous = await loadStatementStatsSnapshot(store, environment);
  const evaluated =
    previous === null
      ? snapshot
      : snapshotWithRecentStatements(snapshot, previous);
  const report = evaluateDbHygiene(
    evaluated,
    PERFORMANCE_DB_HYGIENE_THRESHOLDS
  );
  process.stdout.write(`${formatDbHygieneReport(report)}\n`);
  await saveStatementStatsSnapshot(store, environment, snapshot.statements);
  return report.ok;
}

if (import.meta.main) {
  const environment = process.env['SECRETS_ENV']?.trim() || LOCAL_SECRETS_ENV;
  let passed = false;
  try {
    passed = await measure(environment);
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
