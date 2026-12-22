import { SpaceDeviceCommand } from '@libs/spaces-shared-ts/space-device-control';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { keyValueRoomClientKeywords } from '@pkgs/room-root-client-ts/keys';
import { KeyValueClientRoomStorage } from '@pkgs/room-root-client-ts/storage';

async function moveLegacyQueue(
  kv: Kv,
  spaceId: string,
  viewingId: string
): Promise<void> {
  const keys = keyValueRoomClientKeywords(spaceId, viewingId);
  if ((await kv.get(keys.queue)) !== null) return;
  const legacyKeys = keyValueRoomClientKeywords(spaceId);
  const legacy = new KeyValueClientRoomStorage(
    kv,
    legacyKeys.committed,
    legacyKeys.queue
  );
  const pending = await legacy.loadQueued();
  await new KeyValueClientRoomStorage(
    kv,
    keys.committed,
    keys.queue
  ).saveQueued(
    pending.filter(
      ({ payload }) =>
        SpaceDeviceCommand.is(payload) && payload.payload.clientId === viewingId
    )
  );
}

export async function createSpaceRoomStorage(
  kv: Kv,
  spaceId: string,
  clientId: string | undefined
): Promise<KeyValueClientRoomStorage> {
  const viewingId = clientId?.replace(/^away:/, '');
  const keys = keyValueRoomClientKeywords(spaceId, viewingId);
  const storage = new KeyValueClientRoomStorage(kv, keys.committed, keys.queue);
  if (viewingId !== undefined)
    await moveLegacyQueue(kv, spaceId, viewingId).catch(() => undefined);
  return storage;
}
