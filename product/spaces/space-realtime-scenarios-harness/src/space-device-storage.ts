import { createSpaceRoomStorage } from '@product/spaces-client/space-room-storage';
import { assert } from '@platform/assert-shared/singleton';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { InMemoryClientStorage } from '@platform/room-adapter-memory-shared/client-storage';
import type { QueuedCommand } from '@platform/room-shared/core-storage';

export class SpaceDeviceStorage extends InMemoryClientStorage {
  readonly kv = new KvImplInMemory();

  constructor(
    private readonly spaceId: string,
    private readonly device: string
  ) {
    super();
    assert.nonEmptyString(spaceId, 'a device stores the room of one space');
    assert.nonEmptyString(device, 'a device has a name');
  }

  override async loadQueued(): Promise<QueuedCommand[]> {
    const stored = await createSpaceRoomStorage(
      this.kv,
      this.spaceId,
      this.device
    );
    return stored.loadQueued();
  }
}
