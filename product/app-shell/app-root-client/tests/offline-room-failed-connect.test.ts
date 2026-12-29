import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { ClientTransportHandlers } from '@platform/room-shared/transport';
import { alwaysOnLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createOfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import { createOfflineRoomTransport } from '@product/app-root-client/offline-network-realtime';
import { silentOfflineLogger } from './offline-test-logger';

// regression: offline-room-failed-connect-strands-host
test('a room whose first connection fails keeps the adapter that will reconnect it', async () => {
  const controller = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await controller.ready();
  const adapters: ClientTransportHandlers[] = [];
  let destroys = 0;
  let opens = 0;
  const room = createOfflineRoomTransport(
    controller,
    () => ({
      isConnected: false,
      connect: () => Promise.reject(new Error('server unreachable')),
      sendJson: () => undefined,
      subscribe: () => () => undefined,
      onHandlers: (next) => {
        adapters.push(next);
        return () => undefined;
      },
      destroy: () => {
        destroys += 1;
      },
    }),
    alwaysOnLifecycle()
  );
  room.onHandlers({
    onOpen: () => {
      opens += 1;
    },
  });

  await expect(room.connect()).rejects.toThrow('server unreachable');
  expect(destroys).toBe(0);

  adapters[0]?.onOpen?.();
  expect(opens).toBe(1);
});

test('a room left while it was still opening stays closed without reporting a failure', async () => {
  const controller = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await controller.ready();
  let opens = 0;
  const room = createOfflineRoomTransport(
    controller,
    () => {
      opens += 1;
      throw new Error('a room that was left must not open again');
    },
    alwaysOnLifecycle()
  );
  room.destroy();

  await room.connect();

  expect(opens).toBe(0);
  expect(room.isConnected).toBe(false);
});

// regression: leaving-a-space-rereads-everything
test('only a room that is lost says so, never one that its owner closed', async () => {
  const controller = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await controller.ready();
  let closes = 0;
  const openRoom = async () => {
    const room = createOfflineRoomTransport(
      controller,
      () => ({
        isConnected: true,
        connect: () => undefined,
        sendJson: () => undefined,
        subscribe: () => () => undefined,
        onHandlers: () => () => undefined,
        destroy: () => undefined,
      }),
      alwaysOnLifecycle()
    );
    room.onHandlers({
      onClose: () => {
        closes += 1;
      },
    });
    await room.connect();
    return room;
  };

  (await openRoom()).destroy();
  expect(closes).toBe(0);

  await openRoom();
  controller.setOffline(true);
  expect(closes).toBe(1);
});
