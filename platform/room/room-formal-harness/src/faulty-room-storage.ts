import { assert } from '@platform/assert-shared/singleton';
import type { Message } from '@platform/message-shared/message';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import type { RoomLiveState } from '@platform/room-shared/live-state';
import type { RoomIdentityErasure } from '@platform/room-shared/room-service';
import type {
  CommandCommit,
  CommandDedupOutcome,
  RoomStorage,
} from '@platform/room-shared/server-core-storage';
import type { LogEntry } from '@platform/room-shared/types';

export type CommitFault = 'none' | 'before' | 'after';

export class FaultyRoomStorage implements RoomStorage {
  readonly inner = new InMemoryRoomStorage();
  private nextFault: CommitFault = 'none';

  armCommitFault(fault: CommitFault): void {
    assert.oneOf(
      fault,
      ['none', 'before', 'after'] as const,
      'commit fault kind must be valid'
    );
    this.nextFault = fault;
  }

  async commitCommand(
    topic: string,
    commandId: string,
    entries: LogEntry[]
  ): Promise<void> {
    assert.nonEmptyString(topic, 'commitCommand requires topic');
    assert.nonEmptyString(commandId, 'commitCommand requires commandId');
    await this.withFault(() =>
      this.inner.commitCommand(topic, commandId, entries)
    );
  }

  async commitCommands(
    topic: string,
    commits: readonly CommandCommit[]
  ): Promise<void> {
    assert.nonEmptyString(topic, 'commitCommands requires topic');
    assert.ok(commits.length > 0, 'commitCommands requires commits');
    await this.withFault(() => this.inner.commitCommands(topic, commits));
  }

  private async withFault(commit: () => Promise<void>): Promise<void> {
    const fault = this.nextFault;
    assert.oneOf(
      fault,
      ['none', 'before', 'after'] as const,
      'an armed fault happens once'
    );
    this.nextFault = 'none';
    if (fault === 'before') throw new Error('storage failed before commit');
    await commit();
    if (fault === 'after') throw new Error('storage reply lost after commit');
  }

  loadLiveState(topic: string): Promise<RoomLiveState | null> {
    return this.inner.loadLiveState(topic);
  }

  replaceLiveState(
    topic: string,
    expectedSeq: number,
    payload: Message | null,
    revision?: number
  ): Promise<boolean> {
    return this.inner.replaceLiveState(topic, expectedSeq, payload, revision);
  }

  eraseIdentity(
    topic: string,
    erasure: RoomIdentityErasure,
    invalidation: { commandId: string; entry: LogEntry }
  ): Promise<void> {
    return this.inner.eraseIdentity(topic, erasure, invalidation);
  }

  loadEventsAfter(
    topic: string,
    afterSeq: number,
    limit?: number
  ): Promise<LogEntry[]> {
    return this.inner.loadEventsAfter(topic, afterSeq, limit);
  }

  getLastSeq(topic: string): Promise<number> {
    return this.inner.getLastSeq(topic);
  }

  getDedupOutcome(
    topic: string,
    commandId: string
  ): Promise<CommandDedupOutcome | null> {
    return this.inner.getDedupOutcome(topic, commandId);
  }

  putDedupOutcome(
    topic: string,
    commandId: string,
    outcome: Extract<CommandDedupOutcome, { kind: 'rejected' }>
  ): Promise<void> {
    return this.inner.putDedupOutcome(topic, commandId, outcome);
  }
}
