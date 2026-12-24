import type { Timers } from '@platform/clock-shared/types';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import { runWebOpfsRecoveryAndReload } from '@platform/sql-client-sqlite-web-client/recover-in-process';
import {
  createWebSqlClient,
  warmWebSqlClient,
} from '@platform/sql-client-sqlite-web-client/web-sql-client';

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
