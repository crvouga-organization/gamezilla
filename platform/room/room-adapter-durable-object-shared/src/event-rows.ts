import { assert } from '@platform/assert-shared/singleton';
import type {
  CommandCommit,
  CommandDedupOutcome,
} from '@platform/room-shared/server-core-storage';
import type { LogEntry } from '@platform/room-shared/types';
import type { RoomDoKeyNs } from './storage-keys';
import { dedupKey, eventKey } from './storage-keys';

export type StoredLogEntry = LogEntry & { readonly _cid?: string };
type StoredEventBatch = {
  readonly _batch: readonly StoredLogEntry[];
  readonly _more?: string;
};
export type StoredEventRow = StoredLogEntry | StoredEventBatch;

const MAX_ROW_CHARACTERS = 512 * 1_024;

function isStoredEventBatch(row: StoredEventRow): row is StoredEventBatch {
  return '_batch' in row && Array.isArray(row._batch);
}

export function unpackStoredRow(
  row: StoredEventRow
): readonly StoredLogEntry[] {
  return isStoredEventBatch(row) ? row._batch : [row];
}

export function storedRowLastSeq(row: StoredEventRow): number | null {
  return unpackStoredRow(row).at(-1)?.seq ?? null;
}

export function moreMayFollow(row: StoredEventRow | null): string | null {
  return row !== null && isStoredEventBatch(row) ? (row._more ?? null) : null;
}

export function encodeEventBatch(
  entries: readonly StoredLogEntry[],
  moreKey: string | null
): StoredEventRow {
  if (moreKey !== null) return { _batch: entries, _more: moreKey };
  const [single] = entries;
  return entries.length === 1 && single !== undefined
    ? single
    : { _batch: entries };
}

export function stripStoredCid(stored: StoredLogEntry): {
  readonly entry: LogEntry;
  readonly commandId: string | undefined;
} {
  if (stored._cid === undefined) return { entry: stored, commandId: undefined };
  const { _cid, ...entry } = stored;
  return { entry, commandId: _cid };
}

export function entriesOf(
  commits: readonly CommandCommit[]
): readonly StoredLogEntry[] {
  return commits.flatMap(({ commandId, entries }) =>
    entries.map((entry) => ({ ...entry, _cid: commandId }))
  );
}

function isSameCommand(
  first: StoredLogEntry,
  next: StoredLogEntry | undefined
): next is StoredLogEntry {
  return first._cid !== undefined && next?._cid === first._cid;
}

function groupEntriesByCommand(
  entries: readonly StoredLogEntry[]
): readonly (readonly StoredLogEntry[])[] {
  const groups: StoredLogEntry[][] = [];
  for (const entry of entries) {
    const prev = groups.at(-1);
    const prevEntry = prev?.at(-1);
    if (
      prev !== undefined &&
      prevEntry !== undefined &&
      isSameCommand(prevEntry, entry)
    ) {
      prev.push(entry);
    } else {
      groups.push([entry]);
    }
  }
  return groups;
}

function splitIntoRowChunks(
  entries: readonly StoredLogEntry[]
): readonly (readonly StoredLogEntry[])[] {
  const chunks: StoredLogEntry[][] = [];
  let chunk: StoredLogEntry[] = [];
  let size = 0;
  for (const group of groupEntriesByCommand(entries)) {
    const added = JSON.stringify(group).length;
    if (chunk.length > 0 && size + added > MAX_ROW_CHARACTERS) {
      chunks.push(chunk);
      chunk = [];
      size = 0;
    }
    chunk.push(...group);
    size += added;
  }
  return chunk.length === 0 ? chunks : [...chunks, chunk];
}

export function combineStoredEntries(
  existingSingle: readonly StoredLogEntry[],
  existingEvents: readonly StoredLogEntry[],
  added: readonly StoredLogEntry[]
): readonly StoredLogEntry[] {
  const lastExisting = existingSingle.at(-1);
  const firstAdded = added[0];
  if (
    existingEvents.length === 0 &&
    (lastExisting === undefined ||
      firstAdded === undefined ||
      firstAdded.seq > lastExisting.seq)
  ) {
    return added.length === 0 ? existingSingle : [...existingSingle, ...added];
  }
  const bySeq = new Map<number, StoredLogEntry>();
  for (const entry of existingEvents) bySeq.set(entry.seq, entry);
  for (const entry of existingSingle) bySeq.set(entry.seq, entry);
  for (const entry of added) bySeq.set(entry.seq, entry);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

export function emptyDedupRows(
  ns: RoomDoKeyNs,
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

export function singleLogWriteMap(
  ns: RoomDoKeyNs,
  entries: readonly StoredLogEntry[],
  moreKey: string | null,
  extraRows: Record<string, unknown> = {}
): Record<string, unknown> {
  const rows: Record<string, unknown> = { ...extraRows };
  const chunks = splitIntoRowChunks(entries);
  for (const [at, chunk] of chunks.entries()) {
    const last = chunk.at(-1);
    assert.defined(last, 'a stored row holds at least one event');
    const isTail = at === chunks.length - 1;
    const key = isTail ? ns.singleLog : eventKey(ns, last.seq);
    rows[key] = encodeEventBatch(chunk, isTail ? moreKey : null);
  }
  return rows;
}

export type KeyedEventRow = {
  readonly key: string;
  readonly row: StoredEventRow;
  readonly seq: number;
};

function keyedRow(
  key: string,
  row: StoredEventRow | undefined
): KeyedEventRow | null {
  if (row === undefined) return null;
  const seq = storedRowLastSeq(row);
  return seq === null ? null : { key, row, seq };
}

export function selectLastRow(
  singleLogKey: string,
  singleRow: StoredEventRow | undefined,
  listed: ReadonlyMap<string, StoredEventRow>
): KeyedEventRow | null {
  const single = keyedRow(singleLogKey, singleRow);
  const firstEvent = listed.entries().next().value;
  const event =
    firstEvent === undefined ? null : keyedRow(firstEvent[0], firstEvent[1]);
  if (single === null) return event;
  if (event === null) return single;
  return single.seq >= event.seq ? single : event;
}

export function mergedStoredEntries(
  singleRow: StoredEventRow | undefined,
  listed: Iterable<StoredEventRow>
): readonly StoredLogEntry[] {
  const eventEntries: StoredLogEntry[] = [];
  for (const row of listed) eventEntries.push(...unpackStoredRow(row));
  if (singleRow === undefined) return eventEntries;
  const singleEntries = unpackStoredRow(singleRow);
  if (eventEntries.length === 0) return singleEntries;
  return [...singleEntries, ...eventEntries].sort((a, b) => a.seq - b.seq);
}
