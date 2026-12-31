import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { RoomClient } from '@platform/room-client/room-client';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import type { ClientTransport } from '@platform/room-shared/transport';
import { assertRoomModuleName } from '@platform/room-shared/types';
import type { SpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import { createSpaceModule } from '@product/spaces-shared/space-module';

function offlineTransport(): ClientTransport {
  return {
    isConnected: false,
    connect: () => {},
    sendJson: () => {},
    subscribe: () => () => {},
    onHandlers: () => () => {},
    destroy: () => {},
  };
}

type SpaceRoom = SpaceOpenRoomEntry['room'];

export async function openSpaceRoom(
  spaceId: string,
  overrides: Partial<SpaceRoom> = {},
  transport: ClientTransport = offlineTransport(),
  identity = 'alice'
): Promise<SpaceRoom> {
  const time = createHarnessClock();
  const { committed, queue } = keyValueRoomClientKeywords(spaceId);
  let ids = 0;
  const room = await RoomClient.open({
    topic: `space:${spaceId}`,
    module: createSpaceModule(assertRoomModuleName('space'), [], {
      now: time.clock.now,
      random: () => 0,
      authority: false,
    }),
    storage: new KeyValueClientRoomStorage(
      new KvImplInMemory(),
      committed,
      queue
    ),
    transport,
    identity,
    ...time,
    createId: () => `stub-${String(++ids)}`,
    onError: () => {},
  });
  return Object.assign(room, overrides);
}

export function watchTestRoom(room: SpaceRoom) {
  const listeners = new Set<() => void>();
  const { watch } = room.state;
  return {
    notify: () => {
      for (const listener of listeners) listener();
    },
    watch(listener: () => void) {
      const stop = watch(listener);
      listeners.add(listener);
      return () => {
        stop();
        listeners.delete(listener);
      };
    },
  };
}
