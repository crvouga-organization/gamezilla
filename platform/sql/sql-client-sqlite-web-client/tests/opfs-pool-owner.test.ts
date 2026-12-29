import { expect, test } from 'bun:test';
import { createInMemoryTabLocks } from '@platform/browser-shared/in-memory-tab-locks';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { OpfsSahPool } from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import {
  EARLIER_OWNER_WAIT_MS,
  OpfsSahPoolBackend,
} from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import { isLikelyOpfsLockError } from '@platform/sql-client-sqlite-web-shared/open-retry';
import { sqliteWorkerRequest } from '@platform/sql-client-sqlite-web-shared/protocol';
import { createSqliteWorkerHost } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-host';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

const sqlite = await sqlite3InitModule();

function memoryPool(changes: Partial<OpfsSahPool> = {}): OpfsSahPool {
  return {
    openDb: () => new sqlite.oo1.DB(':memory:'),
    pauseVfs: () => undefined,
    unpauseVfs: () => Promise.resolve(),
    importDb: () => Promise.resolve(0),
    wipeFiles: () => Promise.resolve(),
    ...changes,
  };
}

function workersOn(locks: TabLocks) {
  const { clock, timers } = createHarnessClock();
  let opens = 0;
  return {
    clock,
    opens: () => opens,
    worker: (changes: Partial<OpfsSahPool> = {}) =>
      new OpfsSahPoolBackend(
        sqlite,
        timers,
        () => {
          opens += 1;
          return Promise.resolve(memoryPool(changes));
        },
        locks
      ),
  };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
}

// regression: reload-met-the-open-files-of-the-page-before
test('a worker touches the files only once the worker before it has let go, and then opens at its first try', async () => {
  const locks = createInMemoryTabLocks();
  const { worker, opens, clock } = workersOn(locks);
  const leaving = await worker().open('app');
  const opening = worker().open('app');
  await settle();
  expect(locks.waiting('opfs-sahpool:app')).toBe(1);
  expect(opens()).toBe(1);

  await leaving.db.disconnect();
  const { db } = await opening;
  expect(opens()).toBe(2);
  expect(clock.pendingOneShotCount()).toBe(0);
  await db.disconnect();
  expect(await locks.held()).toEqual([]);
});

test('a worker that never lets go is reported as a lock after the wait, and its files stay untouched', async () => {
  const locks = createInMemoryTabLocks();
  const { worker, opens, clock } = workersOn(locks);
  const owner = await worker().open('app');
  const refused = worker()
    .open('app')
    .catch((error: unknown) => error);
  await settle();
  clock.advance(EARLIER_OWNER_WAIT_MS - 1);
  await settle();
  expect(locks.waiting('opfs-sahpool:app')).toBe(1);
  clock.advance(1);
  expect(isLikelyOpfsLockError(await refused)).toBe(true);
  expect(opens()).toBe(1);
  expect(locks.waiting('opfs-sahpool:app')).toBe(0);
  await owner.db.disconnect();
});

test('a worker never waits for itself when it opens again or erases what it has open', async () => {
  const locks = createInMemoryTabLocks();
  const { worker, clock } = workersOn(locks);
  const backend = worker();
  await backend.open('app');
  await backend.open('app');
  await backend.wipe('app');
  expect(await locks.held()).toEqual([]);

  const host = createSqliteWorkerHost(worker());
  const ask = async (op: 'open' | 'resetStore') =>
    (await host.handle(sqliteWorkerRequest(op, op, { dbName: 'app' }))).ok;
  expect(await ask('open')).toBe(true);
  expect(await ask('open')).toBe(true);
  expect(await ask('resetStore')).toBe(true);
  expect(await ask('open')).toBe(true);
  expect(await locks.held()).toEqual(['opfs-sahpool:app']);
  await host.dispose();
  expect(await locks.held()).toEqual([]);
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('the files are let go of even if pausing them fails', async () => {
  const locks = createInMemoryTabLocks();
  const { worker } = workersOn(locks);
  const { db } = await worker({
    pauseVfs: () => {
      throw new Error('Cannot pause VFS');
    },
  }).open('app');
  await expect(async () => db.disconnect()).toThrow('Cannot pause VFS');
  await settle();
  expect(await locks.held()).toEqual([]);
});

test('an open that fails after the file opened closes the file before it lets go', async () => {
  const locks = createInMemoryTabLocks();
  const events: string[] = [];
  const telling: TabLocks = {
    held: locks.held,
    hold: async (name, options, work) => {
      const result = await locks.hold(name, options, work);
      events.push('let go');
      return result;
    },
  };
  const { worker } = workersOn(telling);
  const broken = worker({
    openDb: () => {
      const db = new sqlite.oo1.DB(':memory:');
      const close = db.close.bind(db);
      return Object.assign(db, {
        exec: () => {
          throw new Error('disk I/O error');
        },
        close: () => {
          events.push('close');
          close();
        },
      });
    },
    pauseVfs: () => {
      events.push('pause');
    },
  });
  await expect(broken.open('app')).rejects.toThrow('disk I/O error');
  await settle();
  expect(events).toEqual(['close', 'pause', 'let go']);
  expect(await locks.held()).toEqual([]);
});
