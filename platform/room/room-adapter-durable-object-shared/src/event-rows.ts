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

export const MAX_ROW_CHARACTERS = 512 * 1_024;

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

function groupsThatFitARow(
  pending: readonly StoredLogEntry[],
  commits: readonly CommandCommit[]
): readonly StoredLogEntry[][] {
  const rows: StoredLogEntry[][] = [];
  let row: StoredLogEntry[] = [...pending];
  let size = pending.length === 0 ? 0 : JSON.stringify(pending).length;
  for (const commit of commits) {
    if (commit.entries.length === 0) continue;
    const added = JSON.stringify(commit.entries).length;
    if (row.length > 0 && size + added > MAX_ROW_CHARACTERS) {
      rows.push(row);
      row = [];
      size = 0;
    }
    row.push(...entriesOf([commit]));
    size += added;
  }
  return row.length === 0 ? rows : [...rows, row];
}

export function eventRows(
  ns: RoomDoKeyNs,
  pending: readonly StoredLogEntry[],
  commits: readonly CommandCommit[],
  moreKey: string | null
): Record<string, unknown> {
  const rows: Record<string, unknown> = {};
  const groups = groupsThatFitARow(pending, commits);
  for (const [at, group] of groups.entries()) {
    const last = group.at(-1);
    assert.defined(last, 'a stored row holds at least one event');
    rows[eventKey(ns, last.seq)] = encodeEventBatch(
      group,
      at === groups.length - 1 ? moreKey : null
    );
  }
  for (const { commandId, entries } of commits)
    if (entries.length === 0)
      rows[dedupKey(ns, commandId)] = {
        kind: 'committed',
        entries: [],
      } satisfies CommandDedupOutcome;
  return rows;
}
