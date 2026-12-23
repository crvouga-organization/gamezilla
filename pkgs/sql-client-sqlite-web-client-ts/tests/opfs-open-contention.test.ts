import { expect, test } from 'bun:test';
import type {
  OpfsPoolLocks,
  OpfsSahPool,
} from '@pkgs/sql-client-sqlite-web-client-ts/opfs-sah-pool-backend';
import { OpfsSahPoolBackend } from '@pkgs/sql-client-sqlite-web-client-ts/opfs-sah-pool-backend';
import { isLikelyOpfsLockError } from '@pkgs/sql-client-sqlite-web-shared-ts/open-retry';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

function createTestLocks(): OpfsPoolLocks {
  const held = new Set<string>();
  return {
    request: async (name, options, callback) => {
      if (held.has(name)) {
        if (options.ifAvailable === true) return callback(null);
        throw new Error(`unexpected blocking wait on lock ${name}`);
      }
      held.add(name);
      try {
        return await callback({ name, mode: options.mode ?? 'exclusive' });
      } finally {
        held.delete(name);
      }
    },
  };
}

function createMemoryPool(
  sqlite: Awaited<ReturnType<typeof sqlite3InitModule>>,
  hooks: { readonly onWipe?: () => Promise<void> } = {}
): OpfsSahPool {
  return {
    openDb: () => new sqlite.oo1.DB(':memory:'),
    pauseVfs: () => {},
    unpauseVfs: () => Promise.resolve(),
    importDb: () => Promise.resolve(0),
    wipeFiles: () => hooks.onWipe?.() ?? Promise.resolve(),
  };
}

// regression: opfs-locked-initializer-deletes-pending-work
test('failed pool initialization explicitly preserves existing offline work', async () => {
  let options: unknown;
  const locked = new Error(
    'InvalidStateError: The object is in an invalid state.'
  );
  const sqlite = await sqlite3InitModule();
  const backend = new OpfsSahPoolBackend(sqlite, (input) => {
    options = input;
    return Promise.reject(locked);
  });
  await expect(backend.open('user_740c685e6cc0')).rejects.toBe(locked);
  expect(options).toMatchObject({
    preserveOnInitFailure: true,
    clearOnInit: false,
  });
});

test('concurrent pool initialization in two workers refuses the second with a retryable lock error', async () => {
  const sqlite = await sqlite3InitModule();
  const locks = createTestLocks();
  const started = Promise.withResolvers<void>();
  const finishInstall = Promise.withResolvers<void>();
  let installCalls = 0;

  const first = new OpfsSahPoolBackend(
    sqlite,
    async () => {
      installCalls += 1;
      started.resolve();
      await finishInstall.promise;
      return createMemoryPool(sqlite);
    },
    locks
  );
  const second = new OpfsSahPoolBackend(
    sqlite,
    () => {
      installCalls += 1;
      return Promise.resolve(createMemoryPool(sqlite));
    },
    locks
  );

  const firstOpen = first.open('app');
  await started.promise;

  let contentionError: unknown;
  try {
    await second.open('app');
  } catch (error: unknown) {
    contentionError = error;
  }
  expect(contentionError).toBeInstanceOf(Error);
  expect(isLikelyOpfsLockError(contentionError)).toBe(true);
  expect(installCalls).toBe(1);

  finishInstall.resolve();
  const openedFirst = await firstOpen;
  await openedFirst.db.disconnect();

  const openedSecond = await second.open('app');
  expect(installCalls).toBe(2);
  await openedSecond.db.disconnect();
});

test('concurrent open during wipe fails with a retryable lock error', async () => {
  const sqlite = await sqlite3InitModule();
  const locks = createTestLocks();
  const wiping = Promise.withResolvers<void>();
  const finishWipe = Promise.withResolvers<void>();

  const wiper = new OpfsSahPoolBackend(
    sqlite,
    () =>
      Promise.resolve(
        createMemoryPool(sqlite, {
          onWipe: async () => {
            wiping.resolve();
            await finishWipe.promise;
          },
        })
      ),
    locks
  );
  const opener = new OpfsSahPoolBackend(
    sqlite,
    () => Promise.resolve(createMemoryPool(sqlite)),
    locks
  );

  const wipePromise = wiper.wipe('app');
  await wiping.promise;

  let contentionError: unknown;
  try {
    await opener.open('app');
  } catch (error: unknown) {
    contentionError = error;
  }
  expect(isLikelyOpfsLockError(contentionError)).toBe(true);

  finishWipe.resolve();
  await wipePromise;
});
