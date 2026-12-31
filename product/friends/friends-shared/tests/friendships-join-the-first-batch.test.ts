import { expect, test } from 'bun:test';
import { friendships } from '@product/friends-shared/friendships-query';
import { FRIENDS_SUB } from '@product/friends-shared/sub';

const TICKS_A_BATCH_WAITS = 8;

// regression: first-friends-read-missed-the-shared-batch
test('the first read of friends after a start is asked for in time to share the batch', async () => {
  await FRIENDS_SUB.mutations();
  let statements = 0;
  const rows = friendships.run(
    {
      db: {
        query: async () => {
          statements += 1;
          return [];
        },
      },
      env: {
        actorId: 'alice',
        accountId: 'alice',
        deviceId: 'device-1',
        isAnon: false,
        now: () => new Date('2026-12-09T00:00:00.000Z'),
      },
    },
    {}
  );
  for (let tick = 0; tick < TICKS_A_BATCH_WAITS; tick += 1)
    await Promise.resolve();
  expect(statements).toBe(1);
  await rows;
});
