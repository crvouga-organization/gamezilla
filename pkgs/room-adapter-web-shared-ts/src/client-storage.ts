import { Assert } from '@pkgs/assert-root-shared-ts/assert';
import {
  isMessageEnvelope,
  isPlainRecord,
  type Message,
} from '@pkgs/message-shared-ts/message';
import type {
  ClientRoomStorage,
  QueuedCommand,
} from '@pkgs/room-root-shared-ts/core-storage';
import {
  parseRoomLiveState,
  type RoomLiveState,
  roomLiveState,
} from '@pkgs/room-root-shared-ts/live-state';
import type {
  CommittedLogBlobs,
  CommittedLogManifest,
  SegmentedCommittedLog,
} from '@pkgs/room-root-shared-ts/segmented-committed-log';
import { createSegmentedCommittedLog } from '@pkgs/room-root-shared-ts/segmented-committed-log';
import type { LogEntry } from '@pkgs/room-root-shared-ts/types';

const crash: Assert = Assert.crash();

type WebStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function readJson(raw: string | null): unknown {
  if (raw === null || raw.length === 0) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function parseManifest(raw: unknown): CommittedLogManifest | null {
  if (!isPlainRecord(raw)) return null;
  const lastSeq = raw['lastSeq'];
  const segments = raw['segments'];
  if (!isNonNegativeInt(lastSeq) || !isNonNegativeInt(segments)) return null;
  return { lastSeq, segments };
}

function isStoredLogEntry(item: unknown): item is LogEntry {
  return (
    isPlainRecord(item) &&
    typeof item['seq'] === 'number' &&
    isMessageEnvelope(item['event'])
  );
}

function parseEntries(raw: unknown): LogEntry[] | null {
  if (!Array.isArray(raw) || !raw.every(isStoredLogEntry)) return null;
  return raw;
}

function isQueuedCommand(item: unknown): item is QueuedCommand {
  return (
    isPlainRecord(item) &&
    typeof item['id'] === 'string' &&
    typeof item['ts'] === 'number' &&
    isMessageEnvelope(item['payload'])
  );
}

function webCommittedLogBlobs(
  storage: WebStorage,
  prefix: string
): CommittedLogBlobs {
  const manifestKey = `${prefix}:committed`;
  const segmentKey = (i: number): string => `${prefix}:committed.${String(i)}`;
  return {
    readManifest: () =>
      new Promise((resolve) => {
        const parsed = parseManifest(readJson(storage.getItem(manifestKey)));
        if (parsed === null) storage.removeItem(manifestKey);
        resolve(parsed);
      }),
    writeManifest: (manifest) =>
      new Promise<void>((resolve) => {
        storage.setItem(manifestKey, JSON.stringify(manifest));

        resolve();
      }),
    removeManifest: () =>
      new Promise<void>((resolve) => {
        storage.removeItem(manifestKey);

        resolve();
      }),
    readSegment: (i) =>
      new Promise((resolve) => {
        resolve(parseEntries(readJson(storage.getItem(segmentKey(i)))));
      }),
    writeSegment: (i, entries) =>
      new Promise<void>((resolve) => {
        storage.setItem(segmentKey(i), JSON.stringify(entries));

        resolve();
      }),
    removeSegment: (i) =>
      new Promise<void>((resolve) => {
        storage.removeItem(segmentKey(i));

        resolve();
      }),
  };
}

export class WebClientStorage implements ClientRoomStorage {
  private readonly log: SegmentedCommittedLog;
  private readonly queueKey: string;

  constructor(
    private readonly prefix: string,
    private readonly storage: WebStorage
  ) {
    crash.nonEmptyString(prefix, 'WebClientStorage prefix must be non-empty');
    this.log = createSegmentedCommittedLog(
      webCommittedLogBlobs(storage, prefix)
    );
    this.queueKey = `${prefix}:queue`;
  }

  loadCommitted(): Promise<{ lastSeq: number; entries: LogEntry[] }> {
    return this.log.loadCommitted();
  }

  appendCommitted(entries: readonly LogEntry[]): Promise<void> {
    return this.log.appendCommitted(entries);
  }

  async resetCommitted(): Promise<void> {
    await this.log.resetCommitted();
    this.storage.removeItem(`${this.prefix}:live-checkpoint`);
  }

  loadQueued(): Promise<QueuedCommand[]> {
    return new Promise<QueuedCommand[]>((resolve) => {
      const parsed = readJson(this.storage.getItem(this.queueKey));
      resolve(
        Array.isArray(parsed) && parsed.every(isQueuedCommand) ? parsed : []
      );
    });
  }

  saveQueued(queue: readonly QueuedCommand[]): Promise<void> {
    return new Promise<void>((resolve) => {
      this.storage.setItem(this.queueKey, JSON.stringify(queue));

      resolve();
    });
  }

  loadLiveState(): Promise<RoomLiveState | null> {
    return new Promise<RoomLiveState | null>((resolve) => {
      resolve(
        parseRoomLiveState(
          readJson(this.storage.getItem(`${this.prefix}:live-checkpoint`))
        )
      );
    });
  }

  replaceLiveState(
    expectedSeq: number,
    payload: Message | null
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const liveState =
        payload === null ? null : roomLiveState(expectedSeq, payload);
      const manifest = parseManifest(
        readJson(this.storage.getItem(`${this.prefix}:committed`))
      );
      if ((manifest?.lastSeq ?? 0) !== expectedSeq) {
        resolve(false);
        return;
      }
      const key = `${this.prefix}:live-checkpoint`;
      if (liveState === null) this.storage.removeItem(key);
      else this.storage.setItem(key, JSON.stringify(liveState));
      resolve(true);
    });
  }
}
