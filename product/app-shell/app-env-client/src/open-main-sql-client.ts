import { deferredModule } from '@platform/async-shared/deferred';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { createLogger, type Logger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { isNoStorageError } from '@platform/sql-client-sqlite-web-client/no-storage-error';
import { createWebSqlClient } from '@platform/sql-client-sqlite-web-client/web-sql-client';
import { getMainSqliteDbName } from '@product/app-root-shared/main-sqlite-db-name';
import {
  LOCAL_DATABASE,
  recordLocalDatabaseOpen,
  traceBrowserStartup,
} from './browser-boundaries';
import { OPFS_WIPE_CHANNEL } from './opfs-wipe-channel';

export { OPFS_WIPE_CHANNEL } from './opfs-wipe-channel';

export type CreateWebSqlClient = (
  dbName: string,
  options: {
    readonly timers: Timers;
    readonly logger: Logger;
    readonly wipeChannel: string;
    readonly forceLeaderElection?: boolean;
  }
) => SqlClient;

export async function openMainSqlClient(
  userId: string,
  timers: Timers,
  logger: Logger,
  createClient: CreateWebSqlClient = createWebSqlClient
): Promise<SqlClient> {
  let client: SqlClient | undefined;
  try {
    const opened = createClient(getMainSqliteDbName(userId), {
      timers,
      logger,
      wipeChannel: OPFS_WIPE_CHANNEL,
    });
    client = opened;
    await traceBrowserStartup('db.connect', () => opened.connect());
    recordLocalDatabaseOpen(LOCAL_DATABASE.worker);
    return opened;
  } catch (error) {
    void client?.disconnect().catch(() => undefined);
    if (!isNoStorageError(error))
      recordLocalDatabaseOpen(LOCAL_DATABASE.worker, error);
    throw error;
  }
}

const UNUSABLE_DEVICE_DATA =
  /SQLITE_(?:CORRUPT|NOTADB)|disk image is malformed|file is not a database/iu;

const DISPOSABLE_SQLITE = deferredModule(
  () => import('@platform/sql-client-sqlite-shared/impl-emulates-sqlite')
);

export function isUnusableDeviceData(error: unknown): boolean {
  return (
    isNoStorageError(error) ||
    (error instanceof Error && UNUSABLE_DEVICE_DATA.test(error.message))
  );
}

export async function openDisposableSqlClient(
  clock: Clock,
  reason: unknown
): Promise<SqlClient> {
  createLogger({ name: 'local-database', now: clock.now }).warn(
    'device data is unusable: opening on a disposable database',
    { error: reason instanceof Error ? reason.message : String(reason) }
  );
  const { SqlClientImplEmulatesSqlite } = await DISPOSABLE_SQLITE.load();
  const client = SqlClientImplEmulatesSqlite.open();
  await client.connect();
  recordLocalDatabaseOpen(LOCAL_DATABASE.memory);
  return Object.assign(client, { resetDatabase: () => Promise.resolve() });
}
