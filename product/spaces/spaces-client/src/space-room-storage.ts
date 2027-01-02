import type { Kv } from '@platform/kv-shared/interface';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import { spaceDeviceClientId } from '@product/spaces-device-shared/space-presence-client-id';
import { SpaceDeviceCommand } from '@product/spaces-shared/space-device-control';

export function freeSpaceForSpaceRoom(kv: Kv, spaceId: string): Promise<void> {
  const { committed, queue } = keyValueRoomClientKeywords(spaceId);
  return new KeyValueClientRoomStorage(kv, committed, queue).freeSpace();
}

export async function createSpaceRoomStorage(
  kv: Kv,
  spaceId: string,
  clientId: string | undefined
): Promise<KeyValueClientRoomStorage> {
  const viewingId =
    clientId === undefined ? undefined : spaceDeviceClientId(clientId);
  const keys = keyValueRoomClientKeywords(spaceId, viewingId);
  const storage = new KeyValueClientRoomStorage(kv, keys.committed, keys.queue);
  if (viewingId === undefined || (await kv.get(keys.queue)) !== null)
    return storage;
  const legacyKeys = keyValueRoomClientKeywords(spaceId);
  const legacy = new KeyValueClientRoomStorage(
    kv,
    legacyKeys.committed,
    legacyKeys.queue
  );
  const pending = await legacy.loadQueued();
  await storage.saveQueued(
    pending.filter(
      ({ payload }) =>
        SpaceDeviceCommand.is(payload) && payload.payload.clientId === viewingId
    )
  );
  return storage;
}
