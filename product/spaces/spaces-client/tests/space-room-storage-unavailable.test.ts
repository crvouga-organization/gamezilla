import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword, type Keyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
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

async function openSpaceRoom(kv: Kv) {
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
  return { room, causes };
}

test('a space room still opens when the device store rejects, so the screen never loads forever', async () => {
  const { room, causes } = await openSpaceRoom(
    new KvImplInMemory({ onFault: () => new Error('storage blocked') })
  );
  try {
    expect(causes).toHaveLength(1);
    expect(room.status.read()).toBeDefined();
  } finally {
    room.close();
  }
});

class FullKv extends KvImplInMemory {
  isFull = false;
  override async put(key: Keyword, value: KvRecord): Promise<void> {
    if (this.isFull) throw new Error('storage is full');
    await super.put(key, value);
  }
  override async zap(key: Keyword): Promise<void> {
    await super.zap(key);
    this.isFull = false;
  }
}

test('a full device drops a log nothing reads and then saves the space', async () => {
  const kv = new FullKv();
  const retired = asKeyword('room.sold/committed-kv2');
  await kv.put(retired, {});
  kv.isFull = true;
  const { room, causes } = await openSpaceRoom(kv);
  try {
    expect(causes).toEqual([]);
    expect(await kv.get(retired)).toBeNull();
    const { queue } = keyValueRoomClientKeywords('space', 'phone');
    expect(await kv.get(queue)).not.toBeNull();
  } finally {
    room.close();
  }
});
