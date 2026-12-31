import { expect, test } from 'bun:test';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import { publishPushMessages } from '@platform/sync-engine-server/notify-channels';

// regression: auth-push-outlives-http-invocation
test('request completion waits for every push transport to accept its message', async () => {
  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const topics: Topic[] = [];
  const pubsub: PubSub = {
    publish: (topic) => {
      topics.push(topic);
      return topics.length === 1 ? first.promise : second.promise;
    },
    subscribe: () => () => {},
    status: () => 'connected',
    onStatus: () => () => {},
    close: () => {},
  };
  let completed = false;
  const pending = Promise.resolve(
    publishPushMessages({
      pubsub,
      pushSeqs: new Map<Topic, string>([
        ['user:alice', '1'],
        ['user:bob', '1'],
      ]),
    })
  ).then(() => {
    completed = true;
  });
  await Promise.resolve();
  expect(topics).toEqual(['user:alice', 'user:bob']);
  expect(completed).toBe(false);
  first.resolve();
  await Promise.resolve();
  expect(completed).toBe(false);
  second.resolve();
  await pending;
  expect(completed).toBe(true);
});

function lineThatFails(times: number, canBatch: boolean) {
  const heard: Topic[] = [];
  let left = times;
  const say = async (...topics: readonly Topic[]) => {
    left -= 1;
    if (left >= 0) throw new Error('Network connection lost.');
    heard.push(...topics);
  };
  const pubsub: PubSub = {
    publish: (topic) => say(topic),
    ...(canBatch
      ? {
          publishBatch: (messages: readonly { readonly topic: Topic }[]) =>
            say(...messages.map(({ topic }) => topic)),
        }
      : {}),
    subscribe: () => () => {},
    status: () => 'connected',
    onStatus: () => () => {},
    close: () => {},
  };
  return { heard, pubsub };
}

// regression: a-notice-that-found-no-hub-was-lost
test.each([
  [true, ['user:alice', 'user:bob']],
  [false, ['user:alice']],
] as const)(
  'a notice that does not get through is sent once more (several at once: %s)',
  async (canBatch, topics) => {
    const pushSeqs = new Map<Topic, string>(
      topics.map((topic) => [topic, '7'])
    );
    const once = lineThatFails(1, canBatch);
    await publishPushMessages({ pubsub: once.pubsub, pushSeqs });
    expect(once.heard).toEqual([...topics]);

    const forGood = lineThatFails(Number.POSITIVE_INFINITY, canBatch);
    await publishPushMessages({ pubsub: forGood.pubsub, pushSeqs });
    expect(forGood.heard).toEqual([]);
  }
);
