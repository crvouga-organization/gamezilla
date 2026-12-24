import { createNoopLogger } from '@platform/logger-shared/logger';
import { runPubSubContractTests } from '@platform/pubsub-contract-harness/contract';
import { readHubPublish } from '@platform/pubsub-websocket-server/hub-http';
import { createHubPublisher } from '@platform/pubsub-websocket-server/hub-publisher';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import { loopbackHub } from './loopback-hub';
import { selfAdvancingClock } from './self-advancing-clock';

const logger = createNoopLogger();

runPubSubContractTests(
  'websocket hub',
  async () => {
    const loop = loopbackHub(logger);
    const io = selfAdvancingClock();
    return {
      make: async () => {
        const pubsub = createWebSocketPubSub({
          url: 'ws://hub.test/api/pubsub',
          credentials: async () => ({}),
          openSocket: loop.openSocket,
          timers: io.timers,
          random: () => 0.5,
          logger,
          reconnect: { baseMs: 10, maxMs: 40 },
        });
        await new Promise<void>((resolve) => {
          const off = pubsub.onStatus((status) => {
            if (status !== 'connected') return;
            off();
            resolve();
          });
        });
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
      injectMalformedInbound: async (_subscriber, topic) =>
        loop.deliverMalformed(topic),
      ...io,
      teardown: async () => undefined,
    };
  },
  { supportsDisruptTransport: true }
);
