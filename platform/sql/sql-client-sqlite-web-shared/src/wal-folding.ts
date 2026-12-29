import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { unsafe } from '@platform/sql-shared/sql';

export const WAL_QUIET_MS = 2_000;
export const WAL_KEPT_FRAMES = 32;

type CheckpointRow = {
  readonly busy: number;
  readonly log: number;
  readonly checkpointed: number;
};

export type WalFolding = {
  readonly workStarted: () => void;
  readonly workEnded: (db: Pick<SqlClient, 'query'> | null) => void;
};

async function foldWal(db: Pick<SqlClient, 'query'>): Promise<void> {
  const [wal] = await db.query(
    unsafe<CheckpointRow>('PRAGMA wal_checkpoint(NOOP)')
  );
  if (wal === undefined || wal.log < WAL_KEPT_FRAMES) return;
  await db.query(unsafe<CheckpointRow>('PRAGMA wal_checkpoint(TRUNCATE)'));
}

export function createWalFolding(timers: Timers): WalFolding {
  let running = 0;
  let quiet: unknown = null;
  return {
    workStarted: () => {
      running += 1;
      timers.clearTimeout(quiet);
    },
    workEnded: (db) => {
      running -= 1;
      assert.nonNegativeInteger(running, 'ended work must have been started');
      if (running > 0 || db === null) return;
      quiet = timers.setTimeout(() => {
        void foldWal(db).catch(() => undefined);
      }, WAL_QUIET_MS);
    },
  };
}
