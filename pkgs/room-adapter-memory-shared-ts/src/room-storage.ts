import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Message } from '@pkgs/message-shared-ts/message';
import {
  parseRoomLiveState,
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

type TopicState = {
  entries: LogEntry[];
  dedup: Map<string, CommandDedupOutcome>;
  liveState: RoomLiveState | null;
};

export type RoomStorageTopicSnapshot = {
  readonly liveState: RoomLiveState | null;
  readonly lastSeq: number;
  readonly entries: readonly LogEntry[];
  readonly dedupSize: number;
  readonly dedup?: Readonly<Record<string, CommandDedupOutcome>>;
};

export type RoomStorageTopicReplace = {
  readonly liveState: RoomLiveState | null;
  readonly entries: readonly LogEntry[];
  readonly dedup: Readonly<Record<string, CommandDedupOutcome>>;
};

export class InMemoryRoomStorage implements RoomStorage {
  private readonly topics = new Map<string, TopicState>();

  eraseIdentity(
    topic: string,
    erasure: RoomIdentityErasure,
    invalidation: { commandId: string; entry: LogEntry }
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      const current: RoomStorageTopicSnapshot = this.exportTopic(topic) ?? {
        lastSeq: 0,
        dedupSize: 0,
        entries: [],
        dedup: {},
        liveState: null,
      };
      if (current.dedup?.[invalidation.commandId] !== undefined) {
        resolve();
        return;
      }
      const next = eraseRoomIdentity(
        {
          liveState: current.liveState,
          entries: [...current.entries, invalidation.entry],
          dedup: {
            ...current.dedup,
            [invalidation.commandId]: {
              kind: 'committed' as const,
              entries: [invalidation.entry],
            },
          },
        },
        erasure
      );
      this.replaceTopic(topic, next);

      resolve();
    });
  }

  private getOrCreate(topic: string): TopicState {
    let s = this.topics.get(topic);
    if (s === undefined) {
      s = { entries: [], dedup: new Map(), liveState: null };
      this.topics.set(topic, s);
    }
    return s;
  }

  listTopics(): readonly string[] {
    return [...this.topics.keys()];
  }

  snapshotTopic(topic: string): RoomStorageTopicSnapshot | null {
    const s = this.topics.get(topic);
    if (s === undefined) return null;
    const lastSeq =
      s.entries.length === 0
        ? 0
        : present(
            s.entries[s.entries.length - 1],
            's.entries[s.entries.length - 1]'
          ).seq;
    return {
      liveState: structuredClone(s.liveState),
      lastSeq,
      entries: [...s.entries],
      dedupSize: s.dedup.size,
    };
  }

  exportTopic(topic: string): RoomStorageTopicSnapshot | null {
    const s = this.topics.get(topic);
    if (s === undefined) return null;
    const lastSeq =
      s.entries.length === 0
        ? 0
        : present(
            s.entries[s.entries.length - 1],
            's.entries[s.entries.length - 1]'
          ).seq;
    const dedup: Record<string, CommandDedupOutcome> = {};
    for (const [k, v] of s.dedup) dedup[k] = v;
    return {
      liveState: structuredClone(s.liveState),
      lastSeq,
      entries: [...s.entries],
      dedupSize: s.dedup.size,
      dedup,
    };
  }

  replaceTopic(topic: string, next: RoomStorageTopicReplace): void {
    const dedup = new Map<string, CommandDedupOutcome>();
    for (const [k, v] of Object.entries(next.dedup)) {
      dedup.set(k, v);
    }
    this.topics.set(topic, {
      liveState: structuredClone(next.liveState),
      entries: [...next.entries],
      dedup,
    });
  }

  clearTopic(topic: string): void {
    this.topics.delete(topic);
  }

  loadLiveState(topic: string): Promise<RoomLiveState | null> {
    return new Promise<RoomLiveState | null>((resolve) => {
      resolve(parseRoomLiveState(this.topics.get(topic)?.liveState));
    });
  }

  replaceLiveState(
    topic: string,
    expectedSeq: number,
    payload: Message | null,
    revision?: number
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const current = this.getOrCreate(topic);
      if ((current.entries.at(-1)?.seq ?? 0) !== expectedSeq) {
        resolve(false);
        return;
      }
      if (supersededLiveState(current.liveState, expectedSeq, revision)) {
        resolve(false);
        return;
      }
      current.liveState =
        payload === null ? null : roomLiveState(expectedSeq, payload, revision);
      resolve(true);
    });
  }

  loadEventsAfter(
    topic: string,
    afterSeq: number,
    limit?: number
  ): Promise<LogEntry[]> {
    return new Promise<LogEntry[]>((resolve) => {
      const after = this.getOrCreate(topic).entries.filter(
        (e) => e.seq > afterSeq
      );
      resolve(limit === undefined ? after : after.slice(0, limit));
    });
  }

  getLastSeq(topic: string): Promise<number> {
    return new Promise<number>((resolve) => {
      const s = this.topics.get(topic);
      if (s === undefined || s.entries.length === 0) {
        resolve(0);
        return;
      }
      resolve(
        present(
          s.entries[s.entries.length - 1],
          's.entries[s.entries.length - 1]'
        ).seq
      );
    });
  }

  commitCommand(
    topic: string,
    commandId: string,
    newEntries: LogEntry[]
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      const s = this.getOrCreate(topic);
      const decided = s.dedup.get(commandId);
      if (decided?.kind === 'committed') {
        resolve();
        return;
      }
      if (decided !== undefined)
        throw new Error(`commitCommand: ${commandId} was already refused`);
      const last = s.entries[s.entries.length - 1]?.seq ?? 0;
      let expect = last + 1;
      for (const e of newEntries) {
        if (e.seq !== expect) {
          throw new Error(
            `commitCommand: seq gap expect ${expect} got ${e.seq}`
          );
        }
        expect++;
      }
      s.entries.push(...newEntries);
      s.dedup.set(commandId, { kind: 'committed', entries: [...newEntries] });

      resolve();
    });
  }

  getDedupOutcome(
    topic: string,
    commandId: string
  ): Promise<CommandDedupOutcome | null> {
    return new Promise<CommandDedupOutcome | null>((resolve) => {
      const s = this.topics.get(topic);
      if (s === undefined) {
        resolve(null);
        return;
      }
      resolve(s.dedup.get(commandId) ?? null);
    });
  }

  putDedupOutcome(
    topic: string,
    commandId: string,
    outcome: Extract<CommandDedupOutcome, { kind: 'rejected' }>
  ): Promise<void> {
    const s = this.getOrCreate(topic);
    if (!s.dedup.has(commandId)) s.dedup.set(commandId, outcome);
    return Promise.resolve();
  }
}
