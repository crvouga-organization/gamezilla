import { expect, test } from 'bun:test';
import { readOrElseWhenClosed } from '@platform/sync-engine-harness/invariants';

const closedDatabase = () =>
  Promise.reject(new Error('Cannot use a closed database'));

test('reading a database that a revoked sign-in deleted gives the fallback', async () => {
  expect(await readOrElseWhenClosed(closedDatabase, null)).toBeNull();
  expect(await readOrElseWhenClosed(closedDatabase, [])).toEqual([]);
});

test('reading an open database gives what it holds', async () => {
  expect(
    await readOrElseWhenClosed(() => Promise.resolve(['a']), null)
  ).toEqual(['a']);
});

test('any other failure still surfaces', async () => {
  let thrown: unknown;
  try {
    await readOrElseWhenClosed(
      () => Promise.reject(new Error('disk full')),
      []
    );
  } catch (error) {
    thrown = error;
  }
  expect(String(thrown)).toContain('disk full');
});
