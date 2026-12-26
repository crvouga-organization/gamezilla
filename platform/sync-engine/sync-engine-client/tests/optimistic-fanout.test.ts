import { expect, test } from 'bun:test';
import { buildOptimisticFanout } from '@platform/sync-engine-client/optimistic-fanout';
import { emptySql } from './engine-doubles';

test('optimistic fanout skips system broadcast topics while keeping user topics', async () => {
  let calls = 0;
  const items = await buildOptimisticFanout({
    db: emptySql(),
    env: {
      actorId: 'alice',
      deviceId: 'phone',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(0),
      createId: () => 'id-1',
    },
    capture: {
      tables: ['publications'],
      ids: { publications: ['pub-1'] },
      images: {
        publications: [{ id: 'pub-1', owner_id: 'alice', status: 'published' }],
      },
    },
    topicMap: {
      publications: {
        topics: () => {
          calls++;
          return ['user:alice', 'system:game-puzzle-content'];
        },
        rowImage: {
          companionRows: () =>
            new Map([['user:other', { publications: [{ id: 'pub-2' }] }]]),
        },
      },
    },
  });
  expect(calls).toBe(1);
  expect(items.map((item) => item.topic)).toEqual(['user:alice']);
});
