import type { Clock } from '@platform/clock-shared/types';
import {
  adaptEmulatesPostgresAsPool,
  SqlClientImplEmulatesPostgres,
} from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { Pool } from '@platform/sql-client-postgres-shared/pg-types';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';

export type OpenHarnessEmulatesPostgresFromSeedArgs = {
  readonly seedBytes: Uint8Array;
  readonly clock: Clock;
  readonly logicalName?: string;
};

export type HarnessEmulatesPostgresSqlBundle = {
  readonly sqlClient: SqlClientImplEmulatesPostgres;
  readonly pool: Pool;
  disconnect(): Promise<void>;
  exportBytes(): Uint8Array;
  importBytes(bytes: Uint8Array): void;
};

export function openHarnessEmulatesPostgresFromSeed(
  args: OpenHarnessEmulatesPostgresFromSeedArgs
): HarnessEmulatesPostgresSqlBundle {
  const client = SqlClientImplEmulatesPostgres.open({
    seed: 1,
    now: () => new Date(args.clock.now()),
    dbScope: createPostgresDbScope('public'),
    installSqliteCompat: false,
  });
  client.importDatabaseBytes(args.seedBytes);
  const pool = adaptEmulatesPostgresAsPool(() => client.rawDb);
  return {
    sqlClient: client,
    pool,
    disconnect: () => client.disconnect(),
    exportBytes: () => client.exportDatabaseBytes(),
    importBytes: (bytes) => {
      client.importDatabaseBytes(bytes);
    },
  };
}
