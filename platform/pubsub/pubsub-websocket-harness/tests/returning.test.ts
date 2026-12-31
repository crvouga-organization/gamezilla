import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import { loopbackHub } from './loopback-hub';

const ME = 'user:me';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 8_000; turn++) await Promise.resolve();
}

async function crowd(people: number) {
  const { clock, timers } = createHarnessClock();
  const loop = loopbackHub(createNoopLogger(), {
    positions: {
      timers,
      read: async () => ({ [ME]: '1' }),
      onFailure: () => {},
    },
  });
  const clients = Array.from({ length: people }, (_, at) => {
    const pubsub = createWebSocketPubSub({
      url: 'wss://app.example/api/pubsub',
      credentials: async () => ({}),
      openSocket: loop.openSocket,
      timers,
      random: () => (at + 0.5) / people,
      logger: createNoopLogger(),
    });
    pubsub.subscribe(ME, () => {});
    return pubsub;
  });
  const pass = async (ms: number) => {
    for (let step = 0; step < 10; step++) {
      await settle();
      clock.advance(ms / 10);
    }
    await settle();
  };
  await pass(100);
  const looks = clients.map((client) => client.look?.('now'));
  await pass(100);
  await Promise.all(looks);
  const connected = () =>
    clients.filter((client) => client.status() === 'connected').length;
  return { clients, connected, loop, pass };
}

// regression: every-client-returns-at-once-after-a-release
test('a crowd whose hub restarts comes back fifty a second', async () => {
  const world = await crowd(200);
  expect(world.connected()).toBe(200);
  world.loop.disconnectAll();
  await settle();
  expect(world.connected()).toBe(0);
  await world.pass(1_000);
  expect(world.connected()).toBeGreaterThan(40);
  expect(world.connected()).toBeLessThan(60);
  await world.pass(3_100);
  await world.pass(100);
  expect(world.connected()).toBe(200);
});

test('a few people come back within half a second', async () => {
  const world = await crowd(10);
  world.loop.disconnectAll();
  await world.pass(600);
  expect(world.connected()).toBe(10);
});

test('somebody who looks comes back at once', async () => {
  const world = await crowd(400);
  world.loop.disconnectAll();
  await settle();
  const last = world.clients.at(-1);
  await last?.look?.('patiently');
  await settle();
  expect(last?.status()).toBe('down');
  await last?.look?.('now');
  await world.pass(20);
  expect(last?.status()).toBe('connected');
});
