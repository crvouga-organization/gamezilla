import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OpfsSahPoolBackend } from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

test('a pool that an interrupted start left without files is filled before the database opens', async () => {
  const sqlite = await sqlite3InitModule();
  const pool = { capacity: 0 };
  const unused = () => {
    throw new Error('not used');
  };
  class PoolDb extends sqlite.oo1.DB {
    static importDb = unused;

    constructor() {
      if (pool.capacity === 0) throw new Error('SQLITE_CANTOPEN');
      super(':memory:');
    }
  }
  const install = () =>
    Promise.resolve({
      OpfsSAHPoolDb: PoolDb,
      addCapacity: unused,
      exportFile: unused,
      getCapacity: unused,
      getFileCount: unused,
      getFileNames: unused,
      importDb: unused,
      isPaused: unused,
      pauseVfs: unused,
      reduceCapacity: unused,
      removeVfs: unused,
      reserveMinimumCapacity: (capacity: number) => {
        pool.capacity = Math.max(pool.capacity, capacity);
        return Promise.resolve(pool.capacity);
      },
      unlink: unused,
      unpauseVfs: unused,
      vfsName: 'sahpool-app',
      wipeFiles: unused,
    });
  const backend = new OpfsSahPoolBackend(
    { ...sqlite, installOpfsSAHPoolVfs: install },
    createHarnessClock().timers
  );
  const { persistent } = await backend.open('app');
  expect(persistent).toBe(true);
  expect(pool.capacity).toBe(6);
});
