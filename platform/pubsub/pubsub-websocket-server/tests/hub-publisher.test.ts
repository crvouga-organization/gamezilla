import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { PubSubPublishError } from '@platform/pubsub-shared/pubsub-publish-error';
import {
  PUBSUB_HUB_NAME,
  readHubPublish,
  readHubPublishBatch,
} from '@platform/pubsub-websocket-server/hub-http';
import {
  createHubPublisher,
  HUB_RETRIES_AFTER_MS,
  type HubNamespace,
} from '@platform/pubsub-websocket-server/hub-publisher';

type Delivery = { readonly hub: string; readonly request: Request };

function openHubs(statusOf: (hub: string) => number = () => 200) {
  const deliveries: Delivery[] = [];
  const namespace: HubNamespace = {
    idFromName: (name) => ({ name }),
    get: (id) => ({
      fetch: async (request) => {
        const hub = 'name' in id ? String(id.name) : 'unnamed';
        deliveries.push({ hub, request });
        return new Response(null, { status: statusOf(hub) });
      },
    }),
  };
  return { namespace, deliveries };
}

const byFirstWord = (topic: string) => ({ hub: topic.split(':')[0] ?? topic });

test('messages go to the one shared hub unless told otherwise', async () => {
  const { deliveries, namespace } = openHubs();
  const publisher = createHubPublisher(namespace);

  await publisher.publish('user:one', { n: 1 });
  await publisher.publishBatch?.([
    { topic: 'user:one', data: 1 },
    { topic: 'room:two', data: 2 },
  ]);

  expect(deliveries.map(({ hub }) => hub)).toEqual([
    PUBSUB_HUB_NAME,
    PUBSUB_HUB_NAME,
  ]);
});

test('one message goes to the hub of its topic', async () => {
  const { deliveries, namespace } = openHubs();

  await createHubPublisher(namespace, { routeOf: byFirstWord }).publish(
    'door:one',
    1
  );

  expect(deliveries.map(({ hub }) => hub)).toEqual(['door']);
  const sent = deliveries[0];
  expect(sent && (await readHubPublish(sent.request))?.topic).toBe('door:one');
});

test('a batch reaches every hub once, with that hub’s messages in order', async () => {
  const { deliveries, namespace } = openHubs();

  await createHubPublisher(namespace, {
    routeOf: byFirstWord,
  }).publishBatch?.([
    { topic: 'user:one', data: 1 },
    { topic: 'door:one', data: 2 },
    { topic: 'user:two', data: 3 },
  ]);

  const received = await Promise.all(
    deliveries.map(async ({ hub, request }) => [
      hub,
      (await readHubPublishBatch(request))?.map(({ topic }) => topic),
    ])
  );
  expect(received).toEqual([
    ['user', ['user:one', 'user:two']],
    ['door', ['door:one']],
  ]);
});

test('one hub that refuses fails the whole batch', async () => {
  const { namespace } = openHubs((hub) => (hub === 'door' ? 503 : 200));
  const publisher = createHubPublisher(namespace, { routeOf: byFirstWord });

  expect(
    publisher.publishBatch?.([
      { topic: 'user:one', data: 1 },
      { topic: 'door:one', data: 2 },
    ])
  ).rejects.toThrow(PubSubPublishError);
});

function hubThatFails(failures: readonly (number | 'unreachable')[]) {
  const heard: string[] = [];
  const left = [...failures];
  const namespace: HubNamespace = {
    idFromName: (name) => ({ name }),
    get: () => ({
      fetch: async (request) => {
        const failure = left.shift();
        if (failure === 'unreachable') throw new Error('object was reset');
        if (failure !== undefined)
          return new Response(null, { status: failure });
        heard.push(await request.text());
        return new Response(null, { status: 204 });
      },
    }),
  };
  return { namespace, heard, triesLeft: () => left.length };
}

async function publishThrough(failures: readonly (number | 'unreachable')[]) {
  const clock = createHarnessClock();
  const hub = hubThatFails(failures);
  const outcome = createHubPublisher(hub.namespace, {
    retry: { timers: clock.timers, afterMs: HUB_RETRIES_AFTER_MS },
  })
    .publish('user:one', { n: 1 })
    .then(
      () => 'heard',
      () => 'lost'
    );
  for (let step = 0; step < 30; step += 1) {
    for (let turn = 0; turn < 32; turn += 1) await Promise.resolve();
    clock.clock.advance(100);
  }
  return { outcome: await outcome, hub };
}

// regression: one-restart-of-the-hub-loses-the-push
test('a hub that is restarting hears the message once it is back', async () => {
  const { outcome, hub } = await publishThrough(['unreachable', 503]);
  expect(outcome).toBe('heard');
  expect(hub.heard).toHaveLength(1);
});

test('a message is given up after the last try', async () => {
  const { outcome, hub } = await publishThrough(
    HUB_RETRIES_AFTER_MS.map(() => 'unreachable' as const).concat('unreachable')
  );
  expect(outcome).toBe('lost');
  expect(hub.triesLeft()).toBe(0);
});

test('a message the hub refuses is not sent again', async () => {
  const { outcome, hub } = await publishThrough([400, 400]);
  expect(outcome).toBe('lost');
  expect(hub.triesLeft()).toBe(1);
});
