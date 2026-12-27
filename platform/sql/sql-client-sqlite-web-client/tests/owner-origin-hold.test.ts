import { expect, test } from 'bun:test';
import { createOriginHold } from '@platform/sql-client-sqlite-web-client/owner-origin-hold';
import type { RpcRequest } from '@platform/sql-client-sqlite-web-shared/rpc';

function queryFrom(origin: string): RpcRequest {
  return {
    id: 'req-1',
    dbName: 'db',
    op: 'query',
    payload: { sql: 'SELECT 1', values: [] },
    origin,
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

test('a second hold does not lose waiters from the first hold', async () => {
  const hold = createOriginHold();
  let firstResolved = false;
  let secondResolved = false;
  hold.hold('tab-a');
  void hold.wait(queryFrom('tab-a')).then(() => {
    firstResolved = true;
  });
  hold.hold('tab-a');
  void hold.wait(queryFrom('tab-a')).then(() => {
    secondResolved = true;
  });
  hold.release('tab-a');
  await flushMicrotasks();
  expect(firstResolved).toBe(true);
  expect(secondResolved).toBe(true);
});

test('waiters from other origins are not held', async () => {
  const hold = createOriginHold();
  let otherResolved = false;
  hold.hold('tab-a');
  void hold.wait(queryFrom('tab-b')).then(() => {
    otherResolved = true;
  });
  await flushMicrotasks();
  expect(otherResolved).toBe(true);
  hold.release('tab-a');
});
