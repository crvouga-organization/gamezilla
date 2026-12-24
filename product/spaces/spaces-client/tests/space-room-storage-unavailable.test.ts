import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { ClientTransport } from '@platform/room-shared/transport';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { SpaceRoomFactory } from '@product/spaces-client/create-space-room';
import { createSpaceModule } from '@product/spaces-shared/space-module';

const offline: ClientTransport = {
  isConnected: false,
  connect: () => {},
  sendJson: () => {},
  subscribe: () => () => {},
  onHandlers: () => () => {},
  destroy: () => {},
};

test('a space room still opens when the device store rejects, so the screen never loads forever', async () => {
  const kv = new KvImplInMemory({
    onFault: () => new Error('storage blocked'),
  });
  const time = createHarnessClock();
  let ids = 0;
  const factory = new SpaceRoomFactory(
    time.clock,
    time.timers,
    () => `id-${String(++ids)}`
  );
  const causes: unknown[] = [];
  const room = await factory.create({
    spaceId: 'space',
    module: createSpaceModule(assertRoomModuleName('space'), [], {
      now: time.clock.now,
      random: () => 0,
      authority: false,
    }),
    kv,
    myId: 'alice',
    hostsSpace: false,
    transport: offline,
    clientId: () => 'phone',
    onStorageUnavailable: (cause) => causes.push(cause),
  });
  try {
    expect(causes).toHaveLength(1);
    expect(room.status.read()).toBeDefined();
  } finally {
    room.close();
  }
});
