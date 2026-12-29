import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { PubSub, PubSubStatus } from '@platform/pubsub-shared/interface';
import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@platform/room-shared/transport';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { createOfflineClientEnv } from '@product/app-root-client/offline-client-env';
import { createOfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import { clientEnvDouble, clientPubSubArgs } from './client-env-double';
import { silentOfflineLogger } from './offline-test-logger';

type Line = {
  open: () => void;
  asked: number;
  connects: number;
  ended: boolean;
};

type LiveUpdates = { status: PubSubStatus; closed: boolean };

function roomLines() {
  const lines: Line[] = [];
  const room = (): ClientTransport => {
    const listeners: ClientTransportHandlers[] = [];
    let isConnected = false;
    const line: Line = {
      open: () => {
        isConnected = true;
        for (const listener of listeners) listener.onOpen?.();
      },
      asked: 0,
      connects: 0,
      ended: false,
    };
    lines.push(line);
    return {
      get isConnected() {
        return isConnected;
      },
      connect: () => {
        line.connects += 1;
      },
      sendJson: () => undefined,
      subscribe: () => () => undefined,
      onHandlers: (next) => {
        listeners.push(next);
        return () => undefined;
      },
      destroy: () => {
        line.ended = true;
        isConnected = false;
      },
      probeLiveness: () => {
        line.asked += 1;
      },
    };
  };
  return { lines, room };
}

async function appOnDevice(overrides: Partial<ClientEnv>) {
  const device = createControllableLifecycle();
  const offline = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await offline.ready();
  const source = clientEnvDouble({ lifecycle: device.lifecycle, ...overrides });
  const { env } = createOfflineClientEnv(source, offline);
  return { device, offline, env };
}

async function openedRoom() {
  const { lines, room } = roomLines();
  const app = await appOnDevice({ room });
  const told: string[] = [];
  const opened = app.env.room({
    apiUrl: 'http://localhost',
    topic: 'space:one',
    module: 'space',
    identity: 'alice',
    installId: 'device',
    clientId: 'tab',
    getSessionToken: async () => null,
    clock: app.env.clock,
    timers: app.env.timers,
    random: app.env.random,
  });
  opened.onHandlers({
    onOpen: () => told.push('open'),
    onClose: () => told.push('closed'),
  });
  await opened.connect();
  present(lines[0], 'the first line').open();
  return { ...app, lines, room: opened, told };
}

// regression: lost-network-noticed-late
test('a room says it is gone the moment the device loses its network, and asks again the moment it is back', async () => {
  const { device, lines, room, told } = await openedRoom();
  expect(room.isConnected).toBe(true);

  device.setOnline(false);
  expect(room.isConnected).toBe(false);
  expect(told).toEqual(['open', 'closed']);
  expect(lines.map((line) => line.ended)).toEqual([true, false]);
  expect(lines[1]).toMatchObject({ connects: 1, asked: 0 });

  device.setOnline(true);
  expect(lines).toHaveLength(2);
  expect(lines[1]?.asked).toBe(1);
  present(lines[1], 'the second line').open();
  expect(room.isConnected).toBe(true);
  expect(told).toEqual(['open', 'closed', 'open']);
});

test('a device that wrongly calls itself offline still reaches its room', async () => {
  const { device, lines, room } = await openedRoom();
  device.setOnline(false);
  present(lines[1], 'the second line').open();
  expect(room.isConnected).toBe(true);
});

test('a room that was left or switched to Work offline ignores the network of the device', async () => {
  const { device, offline, lines, room } = await openedRoom();
  offline.setOffline(true);
  device.setOnline(false);
  device.setOnline(true);
  expect(lines).toHaveLength(1);
  offline.setOffline(false);
  expect(lines).toHaveLength(2);

  room.destroy();
  device.setOnline(false);
  device.setOnline(true);
  expect(lines).toHaveLength(2);
  expect(lines.every((line) => line.ended)).toBe(true);
});

// regression: live-updates-late-after-a-network-change
test('live updates open afresh when the network goes, and again when it is back unless they already work', async () => {
  const opened: LiveUpdates[] = [];
  const { device, env } = await appOnDevice({
    createPubSub: (): PubSub => {
      const line: LiveUpdates = { status: 'connecting', closed: false };
      opened.push(line);
      return {
        publish: async () => undefined,
        subscribe: () => () => undefined,
        status: () => line.status,
        onStatus: () => () => undefined,
        close: () => {
          line.closed = true;
        },
      };
    },
  });
  const push = present(
    env.createPubSub(clientPubSubArgs('wss://app.test/api/pubsub')),
    'live updates'
  );
  const told: PubSubStatus[] = [];
  push.onStatus((status) => told.push(status));
  present(opened[0], 'the first line').status = 'connected';

  device.setOnline(false);
  expect(opened.map((line) => line.closed)).toEqual([true, false]);
  expect(told).toEqual(['down', 'connecting']);

  device.setOnline(true);
  expect(opened.map((line) => line.closed)).toEqual([true, true, false]);

  present(opened[2], 'the third line').status = 'connected';
  device.setOnline(false);
  present(opened[3], 'the fourth line').status = 'connected';
  device.setOnline(true);
  expect(opened).toHaveLength(4);

  push.close();
  device.setOnline(false);
  expect(opened).toHaveLength(4);
});
