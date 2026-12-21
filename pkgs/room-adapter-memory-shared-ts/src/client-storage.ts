import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Message } from '@pkgs/message-shared-ts/message';
import type {
  ClientRoomStorage,
  QueuedCommand,
} from '@pkgs/room-root-shared-ts/core-storage';
import {
  parseRoomLiveState,
  type RoomLiveState,
  roomLiveState,
} from '@pkgs/room-root-shared-ts/live-state';
import type { LogEntry } from '@pkgs/room-root-shared-ts/types';

export class InMemoryClientStorage implements ClientRoomStorage {
  private entries: LogEntry[] = [];
  private queue: readonly QueuedCommand[] = [];
  private liveState: RoomLiveState | null = null;

  loadCommitted(): Promise<{ lastSeq: number; entries: LogEntry[] }> {
    return new Promise<{ lastSeq: number; entries: LogEntry[] }>((resolve) => {
      const n = this.entries.length;
      resolve({
        lastSeq:
          n === 0 ? 0 : present(this.entries[n - 1], 'this.entries[n - 1]').seq,
        entries: this.entries.slice(),
      });
    });
  }

  appendCommitted(entries: readonly LogEntry[]): Promise<void> {
    return new Promise<void>((resolve) => {
      for (let i = 0; i < entries.length; i++)
        this.entries.push(present(entries[i], 'entries[i]'));

      resolve();
    });
  }

  resetCommitted(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.entries = [];
      this.liveState = null;
      assert.equals(
        this.entries.length,
        0,
        'committed entries must be empty after reset'
      );

      resolve();
    });
  }

  loadQueued(): Promise<QueuedCommand[]> {
    return new Promise<QueuedCommand[]>((resolve) => {
      resolve(this.queue.slice());
    });
  }

  saveQueued(queue: readonly QueuedCommand[]): Promise<void> {
    return new Promise<void>((resolve) => {
      assert.array(queue, 'queued commands must be an array');
      this.queue = queue.slice();

      resolve();
    });
  }

  loadLiveState(): Promise<RoomLiveState | null> {
    return new Promise<RoomLiveState | null>((resolve) => {
      resolve(parseRoomLiveState(this.liveState));
    });
  }

  replaceLiveState(
    expectedSeq: number,
    payload: Message | null
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      assert.nonNegativeInteger(
        expectedSeq,
        'expected sequence must be a non-negative integer'
      );
      if ((this.entries.at(-1)?.seq ?? 0) !== expectedSeq) {
        resolve(false);
        return;
      }
      this.liveState =
        payload === null ? null : roomLiveState(expectedSeq, payload);
      resolve(true);
    });
  }
}
