import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { runPubSubContractTests } from '@pkgs/pubsub-contract-harness-ts/contract';
import { readHubPublish } from '@pkgs/pubsub-websocket-server-ts/hub-http';
import { createHubPublisher } from '@pkgs/pubsub-websocket-server-ts/hub-publisher';
import { createWebSocketPubSub } from '@pkgs/pubsub-websocket-shared-ts/create-websocket-pubsub';
import { loopbackHub } from './loopback-hub';
import { selfAdvancingClock } from './self-advancing-clock';

const logger = createNoopLogger();

runPubSubContractTests(
  'websocket hub',
  () => {
    const loop = loopbackHub(logger);
    const io = selfAdvancingClock();
    return Promise.resolve({
      make: async () => {
        const pubsub = createWebSocketPubSub({
          url: 'ws://hub.test/api/pubsub',
          credentials: () => Promise.resolve({}),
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
      makePublishOnly: () =>
        Promise.resolve(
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
          })
        ),
      disruptTransport: () =>
        new Promise<void>((resolve) => {
          loop.disconnectAll();

          resolve();
        }),
      injectMalformedInbound: (_subscriber, topic) =>
        new Promise<void>((resolve) => {
          loop.deliverMalformed(topic);

          resolve();
        }),
      ...io,
      teardown: () => Promise.resolve(undefined),
    });
  },
  { supportsDisruptTransport: true }
);
