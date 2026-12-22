import { SpaceDeviceCommand } from '@libs/spaces-shared-ts/space-device-control';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { keyValueRoomClientKeywords } from '@pkgs/room-root-client-ts/keys';
import { KeyValueClientRoomStorage } from '@pkgs/room-root-client-ts/storage';

export async function createSpaceRoomStorage(
  kv: Kv,
  spaceId: string,
  clientId: string | undefined
): Promise<KeyValueClientRoomStorage> {
  const viewingId = clientId?.replace(/^away:/, '');
  const keys = keyValueRoomClientKeywords(spaceId, viewingId);
  const storage = new KeyValueClientRoomStorage(kv, keys.committed, keys.queue);
  if (viewingId === undefined) return storage;
  // Moving this device's queued commands to its own key is a courtesy. When the
  // device store is full or holds a damaged record it must not keep the space
  // from opening, so a failed move is left for the next visit.
  try {
    if ((await kv.get(keys.queue)) !== null) return storage;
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
          SpaceDeviceCommand.is(payload) &&
          payload.payload.clientId === viewingId
      )
    );
  } catch {
    // Left for the next visit.
  }
  return storage;
}
