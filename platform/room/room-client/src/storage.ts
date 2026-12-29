import { assert } from '@platform/assert-shared/singleton';
import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import type { Keyword } from '@platform/keyword-shared/keyword';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';
import type { Message } from '@platform/message-shared/message';
import { isMessageEnvelope } from '@platform/message-shared/message';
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
import { clientLiveStateKeyword, committedSegmentKeyword } from './keys';

const Committed = createAttrNamespace('room', 'client', 'committed');
const Queue = createAttrNamespace('room', 'client', 'queue');
const LiveState = createAttrNamespace('room', 'client', 'live').jsonOrNull(
  'checkpoint',
  parseRoomLiveState
);

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isObjectRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

const RoomStorageAttr = {
  lastSeq: Committed.integer('last-seq', (v): number =>
    isNonNegativeInt(v) ? v : 0
  ),
  segments: Committed.integer('segments', (v): number =>
    isNonNegativeInt(v) ? v : 0
  ),
  unsaved: Committed.jsonOrNull('unsaved', parseUnsaved),
  entries: Committed.array('entries', (v): unknown[] =>
    Array.isArray(v) ? v : []
  ),
  commands: Queue.array('commands', (v): unknown[] =>
    Array.isArray(v) ? v : []
  ),
} as const;

const LAST_SEQ_KEY = RoomStorageAttr.lastSeq.key;
const SEGMENTS_KEY = RoomStorageAttr.segments.key;
const ENTRIES_KEY = RoomStorageAttr.entries.key;
const COMMANDS_KEY = RoomStorageAttr.commands.key;

function softManifest(raw: KvRecord): CommittedLogManifest | null {
  const lastSeq = raw[LAST_SEQ_KEY];
  const segments = raw[SEGMENTS_KEY];
  if (!isNonNegativeInt(lastSeq) || !isNonNegativeInt(segments)) return null;
  const unsaved = parseUnsaved(raw[RoomStorageAttr.unsaved.key]);
  return { lastSeq, segments, ...(unsaved === null ? {} : { unsaved }) };
}

function softEntries(raw: KvRecord): LogEntry[] | null {
  const entriesRaw = raw[ENTRIES_KEY];
  if (!Array.isArray(entriesRaw)) return null;
  const entries: LogEntry[] = [];
  for (const item of entriesRaw) {
    if (!isObjectRecord(item)) return null;
    if (!isFiniteNumber(item['seq'])) return null;
    if (!isMessageEnvelope(item['event'])) return null;
    entries.push({ ...item, seq: item['seq'], event: item['event'] });
  }
  return entries;
}

function softQueued(raw: KvRecord): QueuedCommand[] | null {
  const commandsRaw = raw[COMMANDS_KEY];
  if (!Array.isArray(commandsRaw)) return null;
  const out: QueuedCommand[] = [];
  for (const item of commandsRaw) {
    if (!isObjectRecord(item)) return null;
    const o = item;
    if (typeof o['id'] !== 'string' || o['id'].length === 0) return null;
    if (!isFiniteNumber(o['ts'])) return null;
    if (!isMessageEnvelope(o['payload'])) return null;
    out.push({ id: o['id'], ts: o['ts'], payload: o['payload'] });
  }
  return out;
}

function kvCommittedLogBlobs(kv: Kv, committedKey: Keyword): CommittedLogBlobs {
  const segmentKey = (i: number): Keyword =>
    committedSegmentKeyword(committedKey, i);
  return {
    readManifest: async () => {
      const raw = await kv.get(committedKey);
      if (raw === null) return null;
      const parsed = softManifest(raw);
      if (parsed === null) await kv.zap(committedKey);
      return parsed;
    },
    writeManifest: (manifest) =>
      kv.put(committedKey, {
        ...RoomStorageAttr.lastSeq(manifest.lastSeq),
        ...RoomStorageAttr.segments(manifest.segments),
        ...(manifest.unsaved === undefined
          ? {}
          : RoomStorageAttr.unsaved(manifest.unsaved)),
      }),
    removeManifest: () => kv.zap(committedKey),
    readSegment: async (i) => {
      const raw = await kv.get(segmentKey(i));
      return raw === null ? null : softEntries(raw);
    },
    writeSegment: (i, entries) =>
      kv.put(segmentKey(i), { ...RoomStorageAttr.entries(entries) }),
    removeSegment: (i) => kv.zap(segmentKey(i)),
  };
}

export class KeyValueClientRoomStorage implements ClientRoomStorage {
  private readonly log: SegmentedCommittedLog;

  constructor(
    private readonly kv: Kv,
    private readonly committedKey: Keyword,
    private readonly queueKey: Keyword
  ) {
    assert.defined(kv, 'KeyValueClientRoomStorage requires a Kv store');
    assert.defined(
      committedKey,
      'KeyValueClientRoomStorage requires a committedKey'
    );
    assert.defined(queueKey, 'KeyValueClientRoomStorage requires a queueKey');
    this.log = createSegmentedCommittedLog(
      kvCommittedLogBlobs(kv, committedKey)
    );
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
    await this.kv.zap(clientLiveStateKeyword(this.committedKey));
  }

  async loadQueued(): Promise<QueuedCommand[]> {
    const raw = await this.kv.get(this.queueKey);
    if (raw === null) return [];
    const parsed = softQueued(raw);
    if (parsed !== null) return parsed;
    await this.kv.zap(this.queueKey);
    return [];
  }

  async saveQueued(queue: readonly QueuedCommand[]): Promise<void> {
    await this.kv.put(this.queueKey, {
      ...RoomStorageAttr.commands(queue),
    });
  }

  async loadLiveState(): Promise<RoomLiveState | null> {
    const raw = await this.kv.get(clientLiveStateKeyword(this.committedKey));
    return raw === null ? null : LiveState.from(raw);
  }

  async replaceLiveState(
    expectedSeq: number,
    payload: Message | null
  ): Promise<boolean> {
    const liveState =
      payload === null ? null : roomLiveState(expectedSeq, payload);
    return this.kv.tx(async (tx) => {
      const raw = await tx.get(this.committedKey);
      const manifest = raw === null ? null : softManifest(raw);
      if ((manifest?.lastSeq ?? 0) !== expectedSeq) return false;
      const key = clientLiveStateKeyword(this.committedKey);
      if (liveState === null) await tx.zap(key);
      else await tx.put(key, LiveState(liveState));
      return true;
    });
  }
}
