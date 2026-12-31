import { createNoopLogger } from '@platform/logger-shared/logger';
import { runPubSubContractTests } from '@platform/pubsub-contract-harness/contract';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import { readHubPublish } from '@platform/pubsub-websocket-server/hub-http';
import { createHubPublisher } from '@platform/pubsub-websocket-server/hub-publisher';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import { createLazyWebSocketPubSub } from '@platform/pubsub-websocket-shared/lazy-websocket-pubsub';
import { loopbackHub } from './loopback-hub';
import { selfAdvancingClock } from './self-advancing-clock';

const logger = createNoopLogger();

async function connected(pubsub: PubSub): Promise<PubSub> {
  await new Promise<void>((resolve) => {
    const off = pubsub.onStatus((status) => {
      if (status !== 'connected') return;
      off();
      resolve();
    });
  });
  return pubsub;
}

function hubWorld(isLoadedOnDemand: boolean) {
  const loop = loopbackHub(logger);
  const io = selfAdvancingClock();
  const ports = { timers: io.timers, random: () => 0.5, logger };
  const open = (): PubSub =>
    createWebSocketPubSub({
      ...ports,
      url: 'ws://hub.test/api/pubsub',
      credentials: async () => ({}),
      openSocket: loop.openSocket,
      reconnect: { baseMs: 10, maxMs: 40 },
    });
  return {
    make: async () => {
      if (!isLoadedOnDemand) return connected(open());
      const pubsub = createLazyWebSocketPubSub(async () => open(), ports);
      const leave = pubsub.subscribe('warm-up', () => undefined);
      await connected(pubsub);
      leave();
      return pubsub;
    },
    makePublishOnly: async () =>
      createHubPublisher({
        idFromName: (name) => ({ name }),
        get: () => ({
          fetch: async (request) => {
            const body = await readHubPublish(request);
            if (body === null) return new Response(null, { status: 400 });
            await loop.hub.publish(body.topic, body.data);
            return new Response(null, { status: 204 });
          },
        }),
      }),
    disruptTransport: async () => loop.disconnectAll(),
    injectMalformedInbound: async (_subscriber: PubSub, topic: Topic) =>
      loop.deliverMalformed(topic),
    ...io,
    teardown: async () => undefined,
  };
}

runPubSubContractTests('websocket hub', async () => hubWorld(false), {
  supportsDisruptTransport: true,
});

runPubSubContractTests(
  'websocket hub, loaded on demand',
  async () => hubWorld(true),
  { supportsDisruptTransport: true }
);
