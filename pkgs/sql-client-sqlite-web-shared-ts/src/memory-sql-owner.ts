import type { Logger } from '@pkgs/logger-shared-ts/logger';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import type { ClientSlot } from './owner-cleanup';
import { disconnectSlot } from './owner-cleanup';
import type { SqlOwner } from './sql-owner';

export function createMemorySqlOwner(args: {
  readonly dbName: string;
  readonly logger: Logger;
}): SqlOwner {
  const slot: ClientSlot<SqlClientImplEmulatesSqlite> = { client: null };
  const { logger } = args;
  void args.dbName;

  return {
    open: async () => {
      await disconnectSlot(slot, logger);
      const client = SqlClientImplEmulatesSqlite.open();
      slot.client = client;
      await client.connect();
      return client;
    },
    close: () => disconnectSlot(slot, logger),
    release: () => undefined,
    resetStore: () => disconnectSlot(slot, logger),
  };
}

export function isMemorySqlClient(client: SqlClient): boolean {
  return client instanceof SqlClientImplEmulatesSqlite;
}
