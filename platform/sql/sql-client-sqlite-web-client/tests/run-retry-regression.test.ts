import { expect, test } from 'bun:test';
import { leaderLostError } from '@platform/sql-client-sqlite-web-shared/rpc';
import { createOwnerReader } from '../src/owner-answers';

test('owner reader retries a lost leader for writes', async () => {
  let attempts = 0;
  const readAgain = createOwnerReader(async () => {});
  const result = await readAgain(async () => {
    attempts += 1;
    if (attempts < 3) throw leaderLostError('Database owner disconnected');
    return { changes: 1, lastInsertRowid: 1 };
  });
  expect(result).toEqual({ changes: 1, lastInsertRowid: 1 });
  expect(attempts).toBe(3);
});
