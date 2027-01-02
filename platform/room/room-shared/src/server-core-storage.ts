import type { Message } from '@platform/message-shared/message';
import type { RoomLiveState } from './live-state';
import type { RoomIdentityErasure } from './room-service';
import type { LogEntry, RoomError } from './types';
import type { UnsavedStore } from './unsaved';

export type CommandDedupOutcome =
  | { kind: 'committed'; entries: LogEntry[] }
  | { kind: 'rejected'; error: RoomError; actorId?: string };

export type CommandCommit = {
  readonly commandId: string;
  readonly entries: LogEntry[];
};

export type CommitOptions = {
  readonly mayWait: boolean;
  readonly mayDefer?: boolean;
};

export interface RoomStorage {
  readonly unsaved?: UnsavedStore;
  loadLiveState(topic: string): Promise<RoomLiveState | null>;
  replaceLiveState(
    topic: string,
    expectedSeq: number,
    payload: Message | null,
    revision?: number
  ): Promise<boolean>;
  eraseIdentity(
    topic: string,
    erasure: RoomIdentityErasure,
    invalidation: { commandId: string; entry: LogEntry }
  ): Promise<void>;
  loadEventsAfter(
    topic: string,
    afterSeq: number,
    limit?: number
  ): Promise<LogEntry[]>;
  getLastSeq(topic: string): Promise<number>;
  commitCommand(
    topic: string,
    commandId: string,
    entries: LogEntry[]
  ): Promise<void>;
  commitCommands?(
    topic: string,
    commits: readonly CommandCommit[],
    options?: CommitOptions
  ): Promise<void>;
  getDedupOutcome(
    topic: string,
    commandId: string
  ): Promise<CommandDedupOutcome | null>;
  putDedupOutcome(
    topic: string,
    commandId: string,
    outcome: Extract<CommandDedupOutcome, { kind: 'rejected' }>
  ): Promise<void>;
  forget?(topic: string): Promise<void>;
}
