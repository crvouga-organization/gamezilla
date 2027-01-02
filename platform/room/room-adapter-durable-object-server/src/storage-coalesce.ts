import {
  type FlushableRoomStorage,
  isFlushableRoomStorage,
} from '@platform/room-adapter-durable-object-shared/storage';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type { RoomModuleName } from '@platform/room-shared/types';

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

  pinOpening(moduleName: RoomModuleName): void {
    const pending = this.storages.get(moduleName)?.pinOpening?.();
    if (pending !== undefined) this.ctx.waitUntil(pending);
  }

  async flushAll(): Promise<void> {
    for (const storage of this.storages.values()) {
      if (storage.hasPending()) {
        await storage.flush();
      }
    }
  }
}
