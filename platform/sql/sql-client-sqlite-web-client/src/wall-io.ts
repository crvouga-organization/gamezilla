import { wallTimers } from '@platform/clock-shared/wall-timers';
import type { Sqlite3Static } from '@platform/sql-client-sqlite-web-shared/oo1-sql-client';
import { OpfsSahPoolBackend } from './opfs-sah-pool-backend';

export function wallOpfsSahPoolBackend(
  sqlite3: Sqlite3Static
): OpfsSahPoolBackend {
  return new OpfsSahPoolBackend(sqlite3, wallTimers);
}
