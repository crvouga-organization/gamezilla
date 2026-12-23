import type { Timers } from '@pkgs/clock-shared-ts/types';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import { runWebOpfsRecoveryAndReload } from '@pkgs/sql-client-sqlite-web-client-ts/recover-in-process';
import {
  createWebSqlClient,
  warmWebSqlClient,
} from '@pkgs/sql-client-sqlite-web-client-ts/web-sql-client';

const WIPE_CHANNEL = 'local-database-wipe';

export function startPage(database: string, timers: Timers) {
  const logger = createNoopLogger();
  warmWebSqlClient();
  return {
    client: createWebSqlClient(database, {
      timers,
      logger,
      wipeChannel: WIPE_CHANNEL,
    }),
    commitEarly: schedulePipelinedCommit,
    clearLocalData: () =>
      runWebOpfsRecoveryAndReload({
        timers,
        logger,
        wipeChannel: WIPE_CHANNEL,
      }),
  };
}
