import type { Clock } from '@pkgs/clock-shared-ts/types';
import {
  adaptEmulatesPostgresAsPool,
  SqlClientImplEmulatesPostgres,
} from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import type { Pool } from '@pkgs/sql-client-postgres-shared-ts/pg-types';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';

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
