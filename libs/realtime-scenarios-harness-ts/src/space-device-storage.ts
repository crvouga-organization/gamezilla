import { createSpaceRoomStorage } from '@libs/spaces-client-ts/space-room-storage';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { InMemoryClientStorage } from '@pkgs/room-adapter-memory-shared-ts/client-storage';
import type { QueuedCommand } from '@pkgs/room-root-shared-ts/core-storage';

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
