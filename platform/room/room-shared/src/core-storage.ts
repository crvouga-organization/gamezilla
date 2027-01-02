import type { Message } from '@platform/message-shared/message';
import type { RoomLiveState } from './live-state';
import type { LogEntry, RoomCommandPayload } from './types';
import type { Unsaved } from './unsaved';

export type QueuedCommand = {
  id: string;
  ts: number;
  payload: RoomCommandPayload;
};

export type StoredLog = {
  lastSeq: number;
  entries: LogEntry[];
  unsaved?: Unsaved;
};

export interface ClientRoomStorage {
  loadCommitted(): Promise<StoredLog>;
  appendCommitted(
    entries: readonly LogEntry[],
    unsaved?: Unsaved | null
  ): Promise<void>;
  resetCommitted(): Promise<void>;
  loadQueued(): Promise<QueuedCommand[]>;
  saveQueued(queue: readonly QueuedCommand[]): Promise<void>;
  loadLiveState(): Promise<RoomLiveState | null>;
  replaceLiveState(
    expectedSeq: number,
    payload: Message | null
  ): Promise<boolean>;
  freeSpace?(): Promise<void>;
}
