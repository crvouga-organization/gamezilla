import type { Message } from '@platform/message-shared/message';
import {
  type RoomLiveState,
  roomLiveState,
  supersededLiveState,
} from '@platform/room-shared/live-state';
import type {
  CommandDedupOutcome,
  RoomStorage,
} from '@platform/room-shared/server-core-storage';
import type { LogEntry } from '@platform/room-shared/types';
import { MAX_UNSAVED_READ_ENTRIES } from '@platform/room-shared/unsaved';
import {
  encodeEventBatch,
  mergedStoredEntries,
  moreMayFollow,
  type StoredEventRow,
  type StoredLogEntry,
  unpackStoredRow,
} from './event-rows';
import type { PackedStorage } from './packed-storage';
import type { RoomDoKeyNs } from './storage-keys';
import { dedupKey, eventKey } from './storage-keys';
import { migrateLegacyBlobToV3, type RoomDoMeta } from './storage-migrate';
import {
  lastKeyedRow,
  readLastSeqFrom,
  requireRoomTip,
  selectLastRow,
} from './storage-tip';

export interface FlushableRoomStorage {
  flush(): Promise<void>;
  hasPending(): boolean;
  pinOpening?(): Promise<void> | undefined;
}

export function isFlushableRoomStorage(
  storage: RoomStorage
): storage is RoomStorage & FlushableRoomStorage {
  return (
    'flush' in storage &&
    typeof storage.flush === 'function' &&
    'hasPending' in storage &&
    typeof storage.hasPending === 'function'
  );
}

export async function replaceLiveStateInStorage(args: {
  readonly kv: PackedStorage;
  readonly ns: RoomDoKeyNs;
  readonly expectedSeq: number;
  readonly payload: Message | null;
  readonly revision: number | undefined;
}): Promise<
  | { readonly replaced: true; readonly wrote: boolean }
  | { readonly replaced: false; readonly currentSeq?: number }
> {
  const { kv, ns, expectedSeq, payload, revision } = args;
  const liveState =
    payload === null ? null : roomLiveState(expectedSeq, payload, revision);
  return kv.transaction(async (tx) => {
    const [currentSeq, previous] = await Promise.all([
      readLastSeqFrom(ns, tx),
      tx.get<RoomLiveState>(ns.liveState),
    ]);
    if (currentSeq !== expectedSeq) return { replaced: false, currentSeq };
    if (supersededLiveState(previous, expectedSeq, revision))
      return { replaced: false };
    if (liveState === null) {
      await tx.delete(ns.liveState);
      return { replaced: true, wrote: false };
    }
    await tx.put(ns.liveState, liveState);
    return { replaced: true, wrote: true };
  });
}

export async function closeGroupedTailInStorage(args: {
  readonly kv: PackedStorage;
  readonly ns: RoomDoKeyNs;
  readonly expected: number | null;
  readonly isMissing: boolean;
  readonly keepLate: boolean;
}): Promise<{ readonly through: number; readonly lateKey: string | null }> {
  const { kv, ns, expected, isMissing, keepLate } = args;
  return kv.transaction(async (tx) => {
    const tail = await lastKeyedRow(ns, tx);
    if (expected !== null && expected !== (tail?.seq ?? 0))
      throw new Error('room log changed before the grouped save closed');
    if (tail === null) return { through: 0, lateKey: null };
    const late = keepLate ? moreMayFollow(tail.row) : null;
    await tx.put(
      tail.key,
      encodeEventBatch(unpackStoredRow(tail.row), null, late)
    );
    if (isMissing) await tx.delete(ns.missingSince);
    return { through: tail.seq, lateKey: late };
  });
}

export async function migrateAndReadTail(
  kv: PackedStorage,
  ns: RoomDoKeyNs
): Promise<{
  readonly legacyRowsPresent: boolean;
  readonly hasPersistedRows: boolean;
  readonly tailRow: StoredEventRow | null;
}> {
  const meta = await kv.get<RoomDoMeta>(ns.meta);
  const migratedLegacy =
    meta === undefined && (await migrateLegacyBlobToV3(kv, ns));
  const [singleRow, listed] = await Promise.all([
    kv.get<StoredEventRow>(ns.singleLog),
    kv.list<StoredEventRow>({
      prefix: ns.eventPrefix,
      reverse: true,
      limit: 1,
    }),
  ]);
  const tail = selectLastRow(ns.singleLog, singleRow, listed);
  return {
    legacyRowsPresent: listed.size > 0,
    hasPersistedRows: meta !== undefined || migratedLegacy || tail !== null,
    tailRow: tail?.row ?? null,
  };
}

export async function readStoredEntries(
  kv: PackedStorage,
  ns: RoomDoKeyNs,
  afterSeq?: number,
  limit?: number
): Promise<readonly StoredLogEntry[]> {
  const listOpts =
    afterSeq === undefined
      ? { prefix: ns.eventPrefix }
      : {
          prefix: ns.eventPrefix,
          startAfter: eventKey(ns, afterSeq),
          ...(limit === undefined ? {} : { limit }),
        };
  const [singleRow, listed] = await Promise.all([
    kv.get<StoredEventRow>(ns.singleLog),
    kv.list<StoredEventRow>(listOpts),
  ]);
  return mergedStoredEntries(singleRow, listed.values());
}

export function isValidReturnAnchor(after: number, lastSeq: number): boolean {
  return (
    Number.isSafeInteger(after) &&
    after >= 0 &&
    after <= lastSeq &&
    lastSeq - after <= MAX_UNSAVED_READ_ENTRIES
  );
}

export function collectLogEntries(args: {
  readonly sources: readonly Iterable<StoredLogEntry>[];
  readonly afterSeq: number;
  readonly limit: number | undefined;
  readonly note: (stored: StoredLogEntry) => LogEntry;
}): LogEntry[] {
  const out: LogEntry[] = [];
  let lastEmittedSeq = args.afterSeq;
  for (const rows of args.sources) {
    for (const stored of rows) {
      const entry = args.note(stored);
      if (entry.seq <= lastEmittedSeq) continue;
      if (args.limit !== undefined && out.length >= args.limit) continue;
      out.push(entry);
      lastEmittedSeq = entry.seq;
    }
  }
  return out;
}

export function canDeferOpening(args: {
  readonly mayDefer: boolean | undefined;
  readonly prevLast: number;
  readonly entryCount: number;
  readonly deferredCount: number;
  readonly hasPersistedRows: boolean;
}): boolean {
  return (
    args.mayDefer === true &&
    args.prevLast === 0 &&
    args.entryCount > 0 &&
    args.deferredCount === 0 &&
    !args.hasPersistedRows
  );
}

export async function readOrStampMissingSince(
  kv: PackedStorage,
  key: string,
  now: number
): Promise<number> {
  const known = await kv.get<number>(key);
  if (known === undefined) await kv.put(key, now);
  return known ?? now;
}

export async function putDedupOutcomeInStorage(args: {
  readonly kv: PackedStorage;
  readonly ns: RoomDoKeyNs;
  readonly expected: number;
  readonly commandId: string;
  readonly outcome: Extract<CommandDedupOutcome, { kind: 'rejected' }>;
}): Promise<{
  readonly saved: CommandDedupOutcome;
  readonly wrote: boolean;
}> {
  const { kv, ns, expected, commandId, outcome } = args;
  const key = dedupKey(ns, commandId);
  return kv.transaction(async (tx) => {
    await requireRoomTip(ns, tx, expected);
    const decided = await tx.get<CommandDedupOutcome>(key);
    if (decided !== undefined) return { saved: decided, wrote: false };
    await tx.put(key, outcome);
    return { saved: outcome, wrote: true };
  });
}
