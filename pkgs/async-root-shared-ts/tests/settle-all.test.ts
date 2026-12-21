import { expect, test } from 'bun:test';
import { settleAll } from '@pkgs/async-root-shared-ts/settle-all';

test('returns every value in the order the work was given', async () => {
  const late = Promise.withResolvers<string>();
  const joined = settleAll([late.promise, Promise.resolve(2)]);
  late.resolve('first');
  expect(await joined).toEqual(['first', 2]);
});

test('waits for all the work and throws the failure that happened first', async () => {
  const broke = new Error('the statement that broke the transaction');
  const followed = new Error('current transaction is aborted');
  const earlier = Promise.withResolvers<undefined>();
  const slow = Promise.withResolvers<undefined>();
  let settled = false;
  const joined = settleAll([
    earlier.promise,
    slow.promise,
    Promise.reject(broke),
  ])
    .catch((reason: unknown) => reason)
    .finally(() => {
      settled = true;
    });
  await Promise.resolve();
  earlier.reject(followed);
  await new Promise((resolve) => setImmediate(resolve));
  expect(settled).toBe(false);
  slow.resolve(undefined);
  expect(await joined).toBe(broke);
});
