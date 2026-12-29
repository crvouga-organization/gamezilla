import { expect, test } from 'bun:test';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { PubSubNotGrantedError } from '@platform/pubsub-shared/pubsub-not-granted-error';
import { PubSubPublishError } from '@platform/pubsub-shared/pubsub-publish-error';
import {
  buildOptimisticFanout,
  createOutboundLiveBuffer,
} from '@platform/sync-engine-client/optimistic-fanout';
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

async function reportedWhenRefused(refusal: Error): Promise<unknown[]> {
  const reported: unknown[] = [];
  const pubsub: PubSub = {
    publish: () => Promise.reject(refusal),
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  const outbound = createOutboundLiveBuffer();
  outbound.enqueue([
    {
      topic: 'user:bob',
      payload: { pushSeq: '0', optimistic: true, rows: { offers: [{}] } },
    },
  ]);
  const warn = console.warn;
  console.warn = (message: unknown) => reported.push(message);
  try {
    await outbound.flush(pubsub);
  } finally {
    console.warn = warn;
  }
  return reported;
}

// regression: rows-for-somebody-else-reported-as-failed
test('rows for somebody else, which only the server may send, are not reported as failed', async () => {
  expect(
    await reportedWhenRefused(new PubSubNotGrantedError('user:bob'))
  ).toEqual([]);
});

test('a publish that fails for another reason is still reported', async () => {
  expect(
    await reportedWhenRefused(new PubSubPublishError('not connected'))
  ).toEqual(['[push] optimistic publish failed user:bob']);
});
