import { present } from '@platform/assert-shared/present';
import type { Message } from '@platform/message-shared/message';
import type {
  ClientRoomStorage,
  QueuedCommand,
  StoredLog,
} from '@platform/room-shared/core-storage';
import {
  parseRoomLiveState,
  type RoomLiveState,
  roomLiveState,
} from '@platform/room-shared/live-state';
import type { LogEntry } from '@platform/room-shared/types';
import type { Unsaved } from '@platform/room-shared/unsaved';

export class CountingClientStorage implements ClientRoomStorage {
  entries: LogEntry[] = [];
  queue: readonly QueuedCommand[] = [];
  appends = 0;
  resets = 0;
  queueSaves = 0;
  appendedEntries = 0;
  private liveState: RoomLiveState | null = null;
  private unsaved: Unsaved | null = null;

  async loadCommitted(): Promise<StoredLog> {
    const n = this.entries.length;
    return {
      lastSeq:
        n === 0 ? 0 : present(this.entries[n - 1], 'this.entries[n - 1]').seq,
      entries: this.entries.slice(),
      ...(this.unsaved === null ? {} : { unsaved: this.unsaved }),
    };
  }

  async appendCommitted(
    entries: readonly LogEntry[],
    unsaved: Unsaved | null = null
  ): Promise<void> {
    this.unsaved = unsaved;
    this.appends += 1;
    this.appendedEntries += entries.length;
    for (const e of entries) this.entries.push(e);
  }

  async resetCommitted(): Promise<void> {
    this.resets += 1;
    this.entries = [];
    this.unsaved = null;
    this.liveState = null;
  }

  async loadQueued(): Promise<QueuedCommand[]> {
    return this.queue.slice();
  }

  async saveQueued(queue: readonly QueuedCommand[]): Promise<void> {
    this.queueSaves += 1;
    this.queue = queue.slice();
  }

  async loadLiveState(): Promise<RoomLiveState | null> {
    return parseRoomLiveState(this.liveState);
  }

  async replaceLiveState(
    expectedSeq: number,
    payload: Message | null
  ): Promise<boolean> {
    if ((this.entries.at(-1)?.seq ?? 0) !== expectedSeq) return false;
    this.liveState =
      payload === null ? null : roomLiveState(expectedSeq, payload);
    return true;
  }
}
