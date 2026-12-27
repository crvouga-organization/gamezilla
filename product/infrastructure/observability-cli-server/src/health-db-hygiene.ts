#!/usr/bin/env bun
// @io-wall-ok process environment

import type { Timers } from '@platform/clock-shared/types';
import {
  type DbHygieneSnapshot,
  evaluateDbHygiene,
  formatDbHygieneReport,
  queryDbHygieneSnapshot,
} from '@platform/observability-cli-shared/db-hygiene';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import { connectPostgresProbe } from '@platform/sql-client-postgres-server/ping';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { healthDbHygieneTimers } from './health-db-hygiene-timers';

export type HealthDbHygieneSession = {
  readonly sqlClient: SqlClient;
  readonly close: () => Promise<void>;
};

export type HealthDbHygieneDeps = {
  readonly openSession: () => Promise<HealthDbHygieneSession>;
  readonly querySnapshot?: (sqlClient: SqlClient) => Promise<DbHygieneSnapshot>;
  readonly timers: Pick<Timers, 'setTimeout'>;
};

async function closeAfterFailure(
  session: HealthDbHygieneSession,
  error: unknown
): Promise<never> {
  try {
    await session.close();
  } catch (closeError: unknown) {
    throw new AggregateError(
      [error, closeError],
      'health-db-hygiene failed and closing its client also failed'
    );
  }
  throw error;
}

export async function queryProductionDbHygiene(
  deps: HealthDbHygieneDeps
): Promise<DbHygieneSnapshot> {
  const querySnapshot = deps.querySnapshot ?? queryDbHygieneSnapshot;
  return connectPostgresProbe(async () => {
    const session = await deps.openSession();
    try {
      const snapshot = await querySnapshot(session.sqlClient);
      await session.close();
      return snapshot;
    } catch (error: unknown) {
      return await closeAfterFailure(session, error);
    }
  }, deps.timers);
}

export async function openProductionDbHygieneSession(
  connectionString: string,
  schema: string
): Promise<HealthDbHygieneSession> {
  const opened = await openPgClient({
    connectionString,
    dbScope: createPostgresDbScope(schema),
    clientOptions: { application_name: 'health-db-hygiene' },
  });
  return {
    sqlClient: opened.sqlClient,
    close: () => opened.sqlClient.disconnect(),
  };
}

async function main(): Promise<void> {
  const connectionString = process.env['OBS_READONLY_DATABASE_URL']?.trim();
  if (connectionString === undefined || connectionString.length === 0) {
    process.stderr.write(
      'health-db-hygiene: OBS_READONLY_DATABASE_URL is not set; cannot verify production database hygiene.\n'
    );
    process.exitCode = 1;
    return;
  }
  const schema = process.env['OBS_DATABASE_SCHEMA'] ?? 'public';
  const snapshot = await queryProductionDbHygiene({
    openSession: () => openProductionDbHygieneSession(connectionString, schema),
    timers: healthDbHygieneTimers,
  });
  const report = evaluateDbHygiene(snapshot);
  const markdown = formatDbHygieneReport(report);
  process.stdout.write(`${markdown}\n`);
  if (!report.ok) {
    process.stderr.write(
      `::error::Production database hygiene failed with ${String(report.findings.length)} finding(s). See summary for details.\n`
    );
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  await main();
}
