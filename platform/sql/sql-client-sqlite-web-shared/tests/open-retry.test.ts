import { expect, test } from 'bun:test';
import type { Logger } from '@platform/logger-shared/logger';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  isLikelyOpfsLockError,
  openWithWaitRetry,
  WEB_OPEN_RETRY_DELAYS_MS,
} from '@platform/sql-client-sqlite-web-shared/open-retry';
import { isSqlOwnerWipeWorthyError } from '@platform/sql-client-sqlite-web-shared/sql-owner';

async function openAfterRefusals(refusals: number, refusal: string) {
  const waits: number[] = [];
  const timers = {
    setTimeout: (fn: () => void, ms: number) => {
      if (ms >= 25_000) return 0;
      waits.push(ms);
      fn();
      return waits.length;
    },
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  };
  const warnings: string[] = [];
  const logger: Logger = {
    ...createNoopLogger(),
    warn: (msg) => warnings.push(msg),
  };
  let asked = 0;
  const result = await openWithWaitRetry({
    databaseName: 'db',
    timers,
    logger,
    openOnce: async () => {
      asked += 1;
      if (asked <= refusals) throw new Error(refusal);
      return 'opened';
    },
  });
  return { result, waits, warnings };
}

// regression: closing-tab-delays-and-alarms-the-next-one
test('open-retry: the moment a closing tab still holds its files is waited for quickly and quietly', async () => {
  const { result, waits, warnings } = await openAfterRefusals(
    3,
    'NoModificationAllowedError: locked'
  );
  expect(result).toBe('opened');
  expect(waits[0]).toBeLessThanOrEqual(50);
  expect(waits.reduce((sum, ms) => sum + ms, 0)).toBeLessThanOrEqual(250);
  expect(warnings).toEqual([]);
});

test('open-retry: files that stay locked are waited for longer and longer, and reported', async () => {
  const { result, waits, warnings } = await openAfterRefusals(
    WEB_OPEN_RETRY_DELAYS_MS.length,
    'NoModificationAllowedError: locked'
  );
  expect(result).toBe('opened');
  expect(waits).toEqual([...WEB_OPEN_RETRY_DELAYS_MS]);
  expect(waits.reduce((sum, ms) => sum + ms, 0)).toBe(15_000);
  expect(new Set(warnings)).toEqual(new Set(['open locked; retrying']));
  expect(warnings).toHaveLength(WEB_OPEN_RETRY_DELAYS_MS.length - 3);
});

// regression: sqlite-web-webkit-locked-handle-not-retried
test('open-retry: a handle WebKit reports as held is waited for, not given up on', async () => {
  const { result, waits } = await openAfterRefusals(
    1,
    'The object is in an invalid state.'
  );
  expect(result).toBe('opened');
  expect(waits).toHaveLength(1);
});

test('open-retry: isLikelyOpfsLockError detects true lock messages only', () => {
  expect(
    isLikelyOpfsLockError(new Error('NoModificationAllowedError: locked'))
  ).toBe(true);
  expect(
    isLikelyOpfsLockError(new Error('createSyncAccessHandle failed'))
  ).toBe(true);
  // regression: sqlite-web-webkit-locked-handle-not-retried
  expect(
    isLikelyOpfsLockError(new Error('The object is in an invalid state.'))
  ).toBe(true);
  expect(
    isLikelyOpfsLockError(
      new DOMException(
        'The object is in an invalid state.',
        'InvalidStateError'
      )
    )
  ).toBe(true);
  expect(isLikelyOpfsLockError(new Error('sqlite3_open_v2 failed'))).toBe(
    false
  );
  expect(isLikelyOpfsLockError(new Error('syntax error'))).toBe(false);
});

test('open-retry: wipe-worthy errors detect corrupt messages, never a full store', () => {
  expect(isSqlOwnerWipeWorthyError(new Error('cannot create file'))).toBe(
    false
  );
  expect(
    isSqlOwnerWipeWorthyError(
      new Error('SQLITE_FULL: database or disk is full')
    )
  ).toBe(false);
  expect(isSqlOwnerWipeWorthyError(new Error('SAH pool is full'))).toBe(false);
  expect(isSqlOwnerWipeWorthyError(new Error('file is not a database'))).toBe(
    true
  );
  expect(isSqlOwnerWipeWorthyError(new Error('syntax error'))).toBe(false);
});

test('open-retry: retry delay schedule is non-empty', () => {
  expect(WEB_OPEN_RETRY_DELAYS_MS.length).toBeGreaterThan(3);
});
