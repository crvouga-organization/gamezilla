import type { Clock } from '@pkgs/clock-shared-ts/types';
import { withIndexTimeout } from '@pkgs/db-indexes-postgres-shared-ts/index-timeout';
import {
  MIGRATE_RECONCILE_CONFIG,
  resolveConfig,
} from '@pkgs/db-indexes-root-shared-ts/config';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';

const CLEANUP_RESERVE_MS = 5000;
const MAX_MIGRATION_MS = resolveConfig(
  MIGRATE_RECONCILE_CONFIG
).defaultDeadlineMs;

export function remainingMigrationMs(clock: Clock, deadline: number) {
  const remaining = Math.floor(deadline - clock.now());
  if (!Number.isSafeInteger(remaining) || remaining < 1)
    throw new Error('PostgreSQL migration deadline expired');
  return remaining;
}

export function migrationDeadline(clock: Clock, releaseDeadline?: string) {
  const localDeadline = clock.now() + MAX_MIGRATION_MS;
  if (releaseDeadline === undefined) return localDeadline;
  const epochMs = Number(releaseDeadline) * 1000;
  if (!/^[1-9][0-9]*$/.test(releaseDeadline) || !Number.isSafeInteger(epochMs))
    throw new Error('Invalid RELEASE_DEADLINE for PostgreSQL migration');
  const deadline = Math.min(localDeadline, epochMs - CLEANUP_RESERVE_MS);
  remainingMigrationMs(clock, deadline);
  return deadline;
}

export function declaredIndexClient(
  client: SqlClient,
  clock: Clock,
  deadline: number
): SqlClient {
  return {
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (q) => client.prepare(q),
    query: (q) => client.query(q),
    transaction: (fn, mode) => client.transaction(fn, mode),
    run(statement) {
      if (
        !/^\s*(?:CREATE\s+(?:UNIQUE\s+)?|DROP\s+)INDEX\s+CONCURRENTLY\b/i.test(
          statement.sql
        )
      )
        return client.run(statement);
      return withIndexTimeout(client, clock, deadline, () =>
        client.run(statement)
      );
    },
  };
}
