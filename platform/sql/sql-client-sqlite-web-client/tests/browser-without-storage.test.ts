import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  isNoStorageError,
  noStorageError,
} from '@platform/sql-client-sqlite-web-client/no-storage-error';
import {
  explainPoolFailure,
  OpfsSahPoolBackend,
} from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
import { isLikelyOpfsLockError } from '@platform/sql-client-sqlite-web-shared/open-retry';
import {
  rehydrateError,
  serializeError,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

const REFUSED = {
  firefox: new DOMException(
    'Security error when calling GetDirectory',
    'SecurityError'
  ),
  safari: new DOMException(
    'The operation failed for an unknown transient reason (e.g. out of memory).',
    'UnknownError'
  ),
  locked: new DOMException(
    'The object is in an invalid state.',
    'InvalidStateError'
  ),
} as const;

function errorOf(work: Promise<unknown>): Promise<unknown> {
  return work.then(
    () => null,
    (error: unknown) => error
  );
}

test.each(['firefox', 'safari'] as const)(
  'a private window that keeps no files says so (%s)',
  async (browser) => {
    const backend = new OpfsSahPoolBackend(
      await sqlite3InitModule(),
      createHarnessClock().timers,
      () => Promise.reject(REFUSED[browser]),
      null
    );
    const failure = await errorOf(backend.open('app'));
    expect(isNoStorageError(failure)).toBe(true);
    expect(failure).toHaveProperty('cause', REFUSED[browser]);
  }
);

test('a failure in a browser that keeps files stays what it is', async () => {
  const keeps = (files: boolean) => () => Promise.resolve(files);
  expect(await errorOf(explainPoolFailure(REFUSED.safari, keeps(true)))).toBe(
    REFUSED.safari
  );
  expect(await errorOf(explainPoolFailure(REFUSED.locked, keeps(false)))).toBe(
    REFUSED.locked
  );
});

test('missing storage is recognised on the page and is not waited for', () => {
  const onThePage = rehydrateError(serializeError(noStorageError()));
  expect(isNoStorageError(onThePage)).toBe(true);
  expect(isLikelyOpfsLockError(onThePage)).toBe(false);
  expect(isNoStorageError(REFUSED.locked)).toBe(false);
});

test('a full device is not treated as a private window when even the file check fails', async () => {
  const full = new DOMException(
    'The quota has been exceeded.',
    'QuotaExceededError'
  );
  expect(await errorOf(explainPoolFailure(full, async () => false))).toBe(full);
});
