import { Assert } from '@platform/assert-shared/assert';
import {
  isMessageEnvelope,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';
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
import type {
  CommittedLogBlobs,
  CommittedLogManifest,
  SegmentedCommittedLog,
} from '@platform/room-shared/segmented-committed-log';
import { createSegmentedCommittedLog } from '@platform/room-shared/segmented-committed-log';
import type { LogEntry } from '@platform/room-shared/types';
import { parseUnsaved, type Unsaved } from '@platform/room-shared/unsaved';

const crash: Assert = Assert.crash();

type WebStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function readJson(raw: string | null): unknown {
  if (raw === null || raw.length === 0) return null;
  try {
    return JSON.parse(raw) as unknown;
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
  const unsaved = parseUnsaved(raw['unsaved']);
  return { lastSeq, segments, ...(unsaved === null ? {} : { unsaved }) };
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
    readManifest: async () => {
      const parsed = parseManifest(readJson(storage.getItem(manifestKey)));
      if (parsed === null) storage.removeItem(manifestKey);
      return parsed;
    },
    writeManifest: async (manifest) => {
      storage.setItem(manifestKey, JSON.stringify(manifest));
    },
    removeManifest: async () => {
      storage.removeItem(manifestKey);
    },
    readSegment: async (i) =>
      parseEntries(readJson(storage.getItem(segmentKey(i)))),
    writeSegment: async (i, entries) => {
      storage.setItem(segmentKey(i), JSON.stringify(entries));
    },
    removeSegment: async (i) => {
      storage.removeItem(segmentKey(i));
    },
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

  loadCommitted(): Promise<StoredLog> {
    return this.log.loadCommitted();
  }

  appendCommitted(
    entries: readonly LogEntry[],
    unsaved: Unsaved | null = null
  ): Promise<void> {
    return this.log.appendCommitted(entries, unsaved);
  }

  async resetCommitted(): Promise<void> {
    await this.log.resetCommitted();
    this.storage.removeItem(`${this.prefix}:live-checkpoint`);
  }

  async loadQueued(): Promise<QueuedCommand[]> {
    const parsed = readJson(this.storage.getItem(this.queueKey));
    return Array.isArray(parsed) && parsed.every(isQueuedCommand) ? parsed : [];
  }

  async saveQueued(queue: readonly QueuedCommand[]): Promise<void> {
    this.storage.setItem(this.queueKey, JSON.stringify(queue));
  }

  async loadLiveState(): Promise<RoomLiveState | null> {
    return parseRoomLiveState(
      readJson(this.storage.getItem(`${this.prefix}:live-checkpoint`))
    );
  }

  async replaceLiveState(
    expectedSeq: number,
    payload: Message | null
  ): Promise<boolean> {
    const liveState =
      payload === null ? null : roomLiveState(expectedSeq, payload);
    const manifest = parseManifest(
      readJson(this.storage.getItem(`${this.prefix}:committed`))
    );
    if ((manifest?.lastSeq ?? 0) !== expectedSeq) return false;
    const key = `${this.prefix}:live-checkpoint`;
    if (liveState === null) this.storage.removeItem(key);
    else this.storage.setItem(key, JSON.stringify(liveState));
    return true;
  }
}
