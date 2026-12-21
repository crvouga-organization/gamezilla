import { present } from '@pkgs/assert-root-shared-ts/present';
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

export class CountingClientStorage implements ClientRoomStorage {
  entries: LogEntry[] = [];
  queue: readonly QueuedCommand[] = [];
  appends = 0;
  resets = 0;
  queueSaves = 0;
  appendedEntries = 0;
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
      this.appends += 1;
      this.appendedEntries += entries.length;
      for (const e of entries) this.entries.push(e);

      resolve();
    });
  }

  resetCommitted(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.resets += 1;
      this.entries = [];
      this.liveState = null;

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
      this.queueSaves += 1;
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
