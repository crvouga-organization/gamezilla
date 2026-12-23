import type { Message } from '@pkgs/message-shared-ts/message';
import {
  type RoomLiveState,
  roomLiveState,
  supersededLiveState,
} from '@pkgs/room-root-shared-ts/live-state';
import type { RoomIdentityErasure } from '@pkgs/room-root-shared-ts/room-service';
import { eraseRoomIdentity } from '@pkgs/room-root-shared-ts/room-service';
import type {
  CommandDedupOutcome,
  RoomStorage,
} from '@pkgs/room-root-shared-ts/server-core-storage';
import type { LogEntry } from '@pkgs/room-root-shared-ts/types';

export class MemoryRoomStorage implements RoomStorage {
  entries: LogEntry[] = [];
  dedup = new Map<string, CommandDedupOutcome>();
  private liveState: RoomLiveState | null = null;

  loadLiveState(): Promise<RoomLiveState | null> {
    return new Promise<RoomLiveState | null>((resolve) => {
      resolve(structuredClone(this.liveState));
    });
  }

  replaceLiveState(
    _topic: string,
    expectedSeq: number,
    payload: Message | null,
    revision?: number
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if ((this.entries.at(-1)?.seq ?? 0) !== expectedSeq) {
        resolve(false);
        return;
      }
      if (supersededLiveState(this.liveState, expectedSeq, revision)) {
        resolve(false);
        return;
      }
      this.liveState =
        payload === null ? null : roomLiveState(expectedSeq, payload, revision);
      resolve(true);
    });
  }

  eraseIdentity(
    _t: string,
    erasure: RoomIdentityErasure,
    invalidation: { commandId: string; entry: LogEntry }
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      this.liveState = eraseRoomIdentity(this.liveState, erasure);
      this.entries = eraseRoomIdentity(
        [...this.entries, invalidation.entry],
        erasure
      );
      this.dedup = new Map(
        Object.entries(
          eraseRoomIdentity(Object.fromEntries(this.dedup), erasure)
        )
      );
      this.dedup.set(invalidation.commandId, {
        kind: 'committed',
        entries: [invalidation.entry],
      });

      resolve();
    });
  }

  loadEventsAfter(
    _t: string,
    afterSeq: number,
    limit?: number
  ): Promise<LogEntry[]> {
    return new Promise<LogEntry[]>((resolve) => {
      const after = this.entries.filter((e) => e.seq > afterSeq);
      resolve(limit === undefined ? after : after.slice(0, limit));
    });
  }

  getLastSeq(): Promise<number> {
    return new Promise<number>((resolve) => {
      resolve(this.entries.at(-1)?.seq ?? 0);
    });
  }

  commitCommand(_t: string, id: string, batch: LogEntry[]): Promise<void> {
    return new Promise<void>((resolve) => {
      const decided = this.dedup.get(id);
      if (decided?.kind === 'committed') {
        resolve();
        return;
      }
      if (decided !== undefined) throw new Error(`${id} was already refused`);
      for (const e of batch) this.entries.push(e);
      this.dedup.set(id, { kind: 'committed', entries: [...batch] });

      resolve();
    });
  }

  getDedupOutcome(_t: string, id: string): Promise<CommandDedupOutcome | null> {
    return new Promise<CommandDedupOutcome | null>((resolve) => {
      resolve(this.dedup.get(id) ?? null);
    });
  }

  putDedupOutcome(
    _t: string,
    id: string,
    o: Extract<CommandDedupOutcome, { kind: 'rejected' }>
  ): Promise<void> {
    if (!this.dedup.has(id)) this.dedup.set(id, o);
    return Promise.resolve();
  }
}
