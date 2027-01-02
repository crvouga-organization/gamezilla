import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { assertKeywordRecord } from '@platform/keyword-shared/keyword';
import type { RoomLiveState } from '@platform/room-shared/live-state';
import type { RoomIdentityErasure } from '@platform/room-shared/room-service';
import { eraseRoomIdentity } from '@platform/room-shared/room-service';
import type {
  CommandCommit,
  CommandDedupOutcome,
} from '@platform/room-shared/server-core-storage';
import type { LogEntry } from '@platform/room-shared/types';
import {
  combineStoredEntries,
  lateKeyOf,
  moreMayFollow,
  type StoredEventRow,
  type StoredLogEntry,
  singleLogWriteMap,
  unpackStoredRow,
} from './event-rows';
import type { RoomDoKeyNs } from './storage-keys';
import { DO_KV_MULTI_KEY_LIMIT, dedupKey } from './storage-keys';
import { requireRoomTip } from './storage-tip';
import type {
  DurableObjectKvStorage,
  DurableObjectKvTransaction,
} from './types';

type KeyNs = RoomDoKeyNs;

type LegacyPersisted = {
  events: LogEntry[];
  dedup: object;
};

export type RoomDoMeta = { lastSeq: number };

function emptyLegacy(): LegacyPersisted {
  return { events: [], dedup: {} };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isLegacyLogEntry(value: unknown): value is LogEntry {
  return (
    isPlainRecord(value) &&
    typeof value['seq'] === 'number' &&
    isPlainRecord(value['event'])
  );
}

function parseLegacyEvent(value: unknown): LogEntry {
  if (!isLegacyLogEntry(value)) {
    throw new Error('room.do legacy blob holds a malformed event');
  }
  return value;
}

function readLegacyEvents(raw: Record<string, unknown>): LogEntry[] {
  const events = raw['events'];
  return Array.isArray(events) ? events.map(parseLegacyEvent) : [];
}

function parseDedup(raw: Record<string, unknown>): object {
  const dedup = raw['dedup'];
  return typeof dedup === 'object' && dedup !== null ? dedup : {};
}

function assertOptionalPersistedState(raw: Record<string, unknown>): void {
  const maybeState = raw['state'];
  if (isPlainRecord(maybeState)) {
    assertKeywordRecord(assert, maybeState, 'room.do persisted state');
  }
}

function parseLegacyPersistedBlob(raw: unknown): LegacyPersisted {
  if (!isPlainRecord(raw)) return emptyLegacy();
  const events = readLegacyEvents(raw);
  assertOptionalPersistedState(raw);
  return { events, dedup: parseDedup(raw) };
}

function chunkKeys(keys: readonly string[], size: number): string[][] {
  assert.positiveInteger(size, 'storage migration batch size must be positive');
  const chunkCount = Math.ceil(keys.length / size);
  assert.nonNegativeInteger(
    chunkCount,
    'storage migration chunk count must be non-negative'
  );
  const chunks: string[][] = [];
  for (let n = 0; n < chunkCount; n += 1) {
    chunks.push(keys.slice(n * size, (n + 1) * size));
  }
  return chunks;
}

async function putEntriesBatched(
  kv: DurableObjectKvTransaction,
  entries: Record<string, unknown>
): Promise<void> {
  for (const chunk of chunkKeys(Object.keys(entries), DO_KV_MULTI_KEY_LIMIT)) {
    const batch: Record<string, unknown> = {};
    for (const k of chunk) {
      batch[k] = entries[k];
    }
    await kv.put(batch);
  }
}

function mapEntries(
  entries: readonly StoredLogEntry[],
  transform?: (entry: StoredLogEntry) => StoredLogEntry
): readonly StoredLogEntry[] {
  return transform === undefined ? entries : entries.map(transform);
}

export function emptyDedupRows(
  ns: KeyNs,
  commits: readonly CommandCommit[]
): Record<string, unknown> {
  const rows: Record<string, unknown> = {};
  for (const { commandId, entries } of commits) {
    if (entries.length === 0) {
      rows[dedupKey(ns, commandId)] = {
        kind: 'committed',
        entries: [],
      } satisfies CommandDedupOutcome;
    }
  }
  return rows;
}

type SingleLogWriteArgs = {
  readonly singleRow: StoredEventRow | undefined;
  readonly tx: DurableObjectKvTransaction;
  readonly ns: KeyNs;
  readonly added: readonly StoredLogEntry[];
  readonly moreKey: string | null;
  readonly lateKey?: string | null;
  readonly compactLegacy: boolean;
  readonly extraRows?: Record<string, unknown>;
  readonly transformExisting?: (entry: StoredLogEntry) => StoredLogEntry;
};

function isNoopSingleLogWrite(
  args: SingleLogWriteArgs,
  lateKey: string | null
): boolean {
  const row = args.singleRow ?? null;
  return (
    args.added.length === 0 &&
    !args.compactLegacy &&
    args.transformExisting === undefined &&
    moreMayFollow(row) === args.moreKey &&
    lateKeyOf(row) === lateKey
  );
}

export async function writeSingleLogRows(
  args: SingleLogWriteArgs
): Promise<void> {
  const { tx, ns, added, moreKey, lateKey = null, compactLegacy } = args;
  const { singleRow, extraRows = {} } = args;
  const listed = compactLegacy
    ? await tx.list<StoredEventRow>({ prefix: ns.eventPrefix })
    : new Map<string, StoredEventRow>();
  if (isNoopSingleLogWrite(args, lateKey)) {
    await putEntriesBatched(tx, extraRows);
    return;
  }
  const existingSingle = mapEntries(
    singleRow === undefined ? [] : unpackStoredRow(singleRow),
    args.transformExisting
  );
  const existingEvents = mapEntries(
    [...listed.values()].flatMap(unpackStoredRow),
    args.transformExisting
  );
  const combined = combineStoredEntries(existingSingle, existingEvents, added);
  const rows = singleLogWriteMap(
    ns,
    combined,
    { more: moreKey, late: lateKey },
    extraRows
  );
  for (const key of listed.keys()) {
    if (!(key in rows)) await tx.delete(key);
  }
  await putEntriesBatched(tx, rows);
}

export async function eraseIdentityInStorage(args: {
  readonly tx: DurableObjectKvTransaction;
  readonly ns: KeyNs;
  readonly erasure: RoomIdentityErasure;
  readonly invalidation: { commandId: string; entry: LogEntry };
  readonly clearMissingSince: boolean;
}): Promise<boolean> {
  const { tx, ns, erasure, invalidation, clearMissingSince } = args;
  if ((await tx.get(dedupKey(ns, invalidation.commandId))) !== undefined)
    return false;
  const singleRow = await requireRoomTip(ns, tx, invalidation.entry.seq - 1);
  const entries = await tx.list({ prefix: ns.dedupPrefix });
  const batch: Record<string, unknown> = {};
  for (const [key, value] of entries) {
    const nextKey = eraseRoomIdentity(key, erasure);
    if (nextKey !== key) await tx.delete(key);
    batch[nextKey] = eraseRoomIdentity(value, erasure);
  }
  await putEntriesBatched(tx, batch);
  const liveState = await tx.get<RoomLiveState>(ns.liveState);
  if (liveState !== undefined)
    await tx.put(ns.liveState, eraseRoomIdentity(liveState, erasure));
  await writeSingleLogRows({
    singleRow,
    tx,
    ns,
    added: [invalidation.entry],
    moreKey: null,
    compactLegacy: true,
    transformExisting: (entry) => eraseRoomIdentity(entry, erasure),
    extraRows: {
      [dedupKey(ns, invalidation.commandId)]: {
        kind: 'committed',
        entries: [invalidation.entry],
      } satisfies CommandDedupOutcome,
      [ns.meta]: { lastSeq: invalidation.entry.seq } satisfies RoomDoMeta,
    },
  });
  if (clearMissingSince) await tx.delete(ns.missingSince);
  return true;
}

export async function migrateLegacyBlobToV3(
  kv: Pick<DurableObjectKvStorage, 'get' | 'transaction'>,
  ns: KeyNs
): Promise<boolean> {
  const raw = await kv.get(ns.legacyBlob);
  if (raw === undefined) return false;
  const legacy = parseLegacyPersistedBlob(raw);
  const entries: Record<string, unknown> = singleLogWriteMap(
    ns,
    legacy.events,
    null
  );
  for (const [commandId, outcome] of Object.entries(legacy.dedup)) {
    entries[dedupKey(ns, commandId)] = outcome;
  }
  const lastSeq =
    legacy.events.length > 0
      ? present(
          legacy.events[legacy.events.length - 1],
          'legacy.events[legacy.events.length - 1]'
        ).seq
      : 0;
  entries[ns.meta] = { lastSeq } satisfies RoomDoMeta;
  await kv.transaction(async (tx) => {
    await putEntriesBatched(tx, entries);
    await tx.delete(ns.legacyBlob);
  });
  return true;
}
