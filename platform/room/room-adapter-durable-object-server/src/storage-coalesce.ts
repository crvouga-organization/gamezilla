import {
  type FlushableRoomStorage,
  isFlushableRoomStorage,
} from '@pkgs/room-adapter-durable-object-shared-ts/storage';
import { roomDoKeyNs } from '@pkgs/room-adapter-durable-object-shared-ts/storage-keys';
import type {
  DurableObjectInstanceState,
  DurableObjectKvStorage,
} from '@pkgs/room-adapter-durable-object-shared-ts/types';
import type { RoomStorage } from '@pkgs/room-root-shared-ts/server-core-storage';
import type { RoomModuleName } from '@pkgs/room-root-shared-ts/types';

export class StorageFlushTracker {
  private readonly storages = new Map<RoomModuleName, FlushableRoomStorage>();

  constructor(private readonly ctx: DurableObjectInstanceState) {}

  track(moduleName: RoomModuleName, storage: RoomStorage): void {
    if (isFlushableRoomStorage(storage)) {
      this.storages.set(moduleName, storage);
    }
  }

  async flushModule(moduleName: RoomModuleName): Promise<void> {
    const storage = this.storages.get(moduleName);
    if (storage?.hasPending()) {
      await storage.flush();
    }
  }

  scheduleModuleFlush(moduleName: RoomModuleName): void {
    const storage = this.storages.get(moduleName);
    if (storage?.hasPending()) {
      this.ctx.waitUntil(storage.flush());
    }
  }

  async flushAll(): Promise<void> {
    for (const storage of this.storages.values()) {
      if (storage.hasPending()) {
        await storage.flush();
      }
    }
  }
}

export async function persistModuleTopic(
  storage: DurableObjectKvStorage,
  moduleName: RoomModuleName,
  topic: string
): Promise<void> {
  const topicKey = roomDoKeyNs(moduleName).topic;
  if ((await storage.get<string>(topicKey)) !== topic) {
    await storage.put(topicKey, topic);
  }
}
