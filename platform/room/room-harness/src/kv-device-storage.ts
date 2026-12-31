import { assert } from '@platform/assert-shared/singleton';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Kv } from '@platform/kv-shared/interface';
import { InMemoryClientStorage } from '@platform/room-adapter-memory-shared/client-storage';
import type { QueuedCommand } from '@platform/room-shared/core-storage';

type Queue = { readonly loadQueued: () => Promise<QueuedCommand[]> };

export class KvDeviceStorage extends InMemoryClientStorage {
  readonly kv: Kv = new KvImplInMemory();

  constructor(private readonly openQueue: (kv: Kv) => Promise<Queue>) {
    super();
    assert.defined(openQueue, 'a device reads its queue the way the app does');
  }

  override async loadQueued(): Promise<QueuedCommand[]> {
    const queue = await this.openQueue(this.kv);
    return queue.loadQueued();
  }
}
