import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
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

export class InMemoryClientStorage implements ClientRoomStorage {
  private entries: LogEntry[] = [];
  private unsaved: Unsaved | null = null;
  private queue: readonly QueuedCommand[] = [];
  private liveState: RoomLiveState | null = null;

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
    assert.array(entries, 'a room log grows by entries');
    for (let i = 0; i < entries.length; i++)
      this.entries.push(present(entries[i], 'entries[i]'));
    this.unsaved = unsaved;
  }

  async resetCommitted(): Promise<void> {
    this.entries = [];
    this.unsaved = null;
    this.liveState = null;
    assert.equals(
      this.entries.length,
      0,
      'committed entries must be empty after reset'
    );
  }

  async loadQueued(): Promise<QueuedCommand[]> {
    return this.queue.slice();
  }

  async saveQueued(queue: readonly QueuedCommand[]): Promise<void> {
    assert.array(queue, 'queued commands must be an array');
    this.queue = queue.slice();
  }

  async loadLiveState(): Promise<RoomLiveState | null> {
    return parseRoomLiveState(this.liveState);
  }

  async replaceLiveState(
    expectedSeq: number,
    payload: Message | null
  ): Promise<boolean> {
    assert.nonNegativeInteger(
      expectedSeq,
      'expected sequence must be a non-negative integer'
    );
    if ((this.entries.at(-1)?.seq ?? 0) !== expectedSeq) return false;
    this.liveState =
      payload === null ? null : roomLiveState(expectedSeq, payload);
    return true;
  }
}
