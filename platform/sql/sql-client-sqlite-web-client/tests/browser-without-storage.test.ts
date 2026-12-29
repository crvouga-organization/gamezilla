import { expect, test } from 'bun:test';
import {
  isNoStorageError,
  noStorageError,
} from '@platform/sql-client-sqlite-web-client/no-storage-error';
import { OpfsSahPoolBackend } from '@platform/sql-client-sqlite-web-client/opfs-sah-pool-backend';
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

async function failureOf(
  refusal: Error,
  keepsFiles: boolean
): Promise<unknown> {
  const backend = new OpfsSahPoolBackend(
    await sqlite3InitModule(),
    () => Promise.reject(refusal),
    null,
    () => Promise.resolve(keepsFiles)
  );
  return backend.open('app').then(
    () => null,
    (error: unknown) => error
  );
}

test.each(['firefox', 'safari'] as const)(
  'a private window that keeps no files says so (%s)',
  async (browser) => {
    expect(isNoStorageError(await failureOf(REFUSED[browser], false))).toBe(
      true
    );
  }
);

test('a failure in a browser that keeps files stays what it is', async () => {
  expect(await failureOf(REFUSED.safari, true)).toBe(REFUSED.safari);
  expect(await failureOf(REFUSED.locked, false)).toBe(REFUSED.locked);
});

test('missing storage is recognised on the page and is not waited for', () => {
  const onThePage = rehydrateError(serializeError(noStorageError()));
  expect(isNoStorageError(onThePage)).toBe(true);
  expect(isLikelyOpfsLockError(onThePage)).toBe(false);
  expect(isNoStorageError(REFUSED.locked)).toBe(false);
});
