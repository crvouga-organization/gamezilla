import type { LogEntry } from '@platform/room-shared/types';
import { type StoredEventRow, storedRowLastSeq } from './event-rows';
import type { RoomDoKeyNs } from './storage-keys';
import type { RoomDoMeta } from './storage-migrate';
import type { DurableObjectKvTransaction } from './types';

type KeyedEventRow = {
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

export function validateSequentialEntries(
  prevLast: number,
  entries: readonly LogEntry[]
): void {
  let expect = prevLast + 1;
  for (const entry of entries) {
    if (entry.seq !== expect) {
      throw new Error(
        `DurableObjectRoomStorage.commitCommand: expected seq ${String(expect)}, got ${String(entry.seq)}`
      );
    }
    expect++;
  }
}

export async function lastKeyedRow(
  ns: RoomDoKeyNs,
  tx: DurableObjectKvTransaction
): Promise<KeyedEventRow | null> {
  const [singleRow, listed] = await Promise.all([
    tx.get<StoredEventRow>(ns.singleLog),
    tx.list<StoredEventRow>({
      prefix: ns.eventPrefix,
      reverse: true,
      limit: 1,
    }),
  ]);
  return selectLastRow(ns.singleLog, singleRow, listed);
}

export async function readLastSeqFrom(
  ns: RoomDoKeyNs,
  tx: DurableObjectKvTransaction
): Promise<number> {
  const tail = await lastKeyedRow(ns, tx);
  if (tail !== null) return tail.seq;
  const meta = await tx.get<RoomDoMeta>(ns.meta);
  return meta?.lastSeq ?? 0;
}

export async function requireRoomTip(
  ns: RoomDoKeyNs,
  tx: DurableObjectKvTransaction,
  expected: number
): Promise<void> {
  const actual = await readLastSeqFrom(ns, tx);
  if (expected !== actual)
    throw new Error(
      `room log changed: expected ${String(expected)}, found ${String(actual)}`
    );
}
