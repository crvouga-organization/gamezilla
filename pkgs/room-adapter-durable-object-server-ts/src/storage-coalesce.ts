import type { Clock } from '@pkgs/clock-shared-ts/types';
import {
  type FlushableRoomStorage,
  isFlushableRoomStorage,
  type RoomStorageCoalesceOptions,
} from '@pkgs/room-adapter-durable-object-shared-ts/storage';
import { roomDoKeyNs } from '@pkgs/room-adapter-durable-object-shared-ts/storage-keys';
import type {
  DurableObjectInstanceState,
  DurableObjectKvStorage,
} from '@pkgs/room-adapter-durable-object-shared-ts/types';
import type { RoomStorage } from '@pkgs/room-root-shared-ts/server-core-storage';
import type { LogEntry, RoomModuleName } from '@pkgs/room-root-shared-ts/types';

export const DEFAULT_COALESCE_MAX_EVENTS = 20;
export const IDLE_FLUSH_DELAY_MS = 25_000;
const ONGOING_MOVE_EVENT_TYPE = 'chess-match/move-applied';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function shouldDeferMatchMoveEntries(
  entries: readonly LogEntry[]
): boolean {
  if (entries.length === 0) return false;
  return entries.every((entry) => {
    if (entry.event.type !== ONGOING_MOVE_EVENT_TYPE) return false;
    const payload = entry.event.payload;
    if (!isRecord(payload)) return false;
    const outcome = payload['outcome'];
    return outcome === 'ongoing' || outcome === undefined;
  });
}

async function ensureIdleFlushAlarm(
  storage: DurableObjectKvStorage,
  clock: Clock
): Promise<void> {
  if (storage.setAlarm === undefined) return;
  const existing = await storage.getAlarm?.();
  if (existing !== null && existing !== undefined) return;
  await storage.setAlarm(clock.now() + IDLE_FLUSH_DELAY_MS);
}

export function createDefaultCoalesceOptions(
  state: DurableObjectInstanceState,
  clock: Clock
): RoomStorageCoalesceOptions {
  let pendingAlarmCheck: Promise<void> | null = null;
  return {
    maxBufferedEvents: DEFAULT_COALESCE_MAX_EVENTS,
    shouldDefer: shouldDeferMatchMoveEntries,
    onDirty: () => {
      if (state.storage.setAlarm === undefined || pendingAlarmCheck !== null) {
        return;
      }
      const work = ensureIdleFlushAlarm(state.storage, clock).finally(() => {
        if (pendingAlarmCheck === work) pendingAlarmCheck = null;
      });
      pendingAlarmCheck = work;
      state.waitUntil(work);
    },
  };
}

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
