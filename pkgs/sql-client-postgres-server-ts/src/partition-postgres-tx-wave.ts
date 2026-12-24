import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { writeConflictsWithState } from './postgres-write-parse';
import { MAX_COMBINED_SQL_WEIGHT } from './read-weight';

const MAX_COMBINED_VALUES = 2_000;

export type PartitionableTxRead = {
  readonly kind: 'read';
  readonly query: Sql<Record<string, unknown>>;
  readonly readTables: ReadonlySet<string> | null;
  readonly sqlWeight: number;
};

export type PartitionableTxWrite = {
  readonly kind: 'write';
  readonly query: Sql<Record<string, unknown>>;
  readonly writeTable: string;
  readonly readTables: ReadonlySet<string>;
  readonly appendOnlyInsert: boolean;
};

export type PartitionableTxItem = PartitionableTxRead | PartitionableTxWrite;

export type TxWavePartitionLimits = {
  readonly maxPerStatement: number;
  readonly maxWritesPerStatement: number;
};

type BatchAccumulator<T extends PartitionableTxItem> = {
  items: T[];
  writeTables: Set<string>;
  nonAppendWriteTables: Set<string>;
  writeReadTables: Set<string>;
  writeCount: number;
  boundValues: number;
  readWeight: number;
};

function emptyBatchAccumulator<
  T extends PartitionableTxItem,
>(): BatchAccumulator<T> {
  return {
    items: [],
    writeTables: new Set<string>(),
    nonAppendWriteTables: new Set<string>(),
    writeReadTables: new Set<string>(),
    writeCount: 0,
    boundValues: 0,
    readWeight: 0,
  };
}

function readConflictsWithWrites(
  item: PartitionableTxRead,
  writeTables: ReadonlySet<string>
): boolean {
  if (writeTables.size === 0) return false;
  if (item.readTables === null) return true;
  for (const table of item.readTables) {
    if (writeTables.has(table)) return true;
  }
  return false;
}

function itemConflictsWithAccumulator<T extends PartitionableTxItem>(
  acc: BatchAccumulator<T>,
  item: T
): boolean {
  if (item.kind === 'read') {
    return readConflictsWithWrites(item, acc.writeTables);
  }
  return writeConflictsWithState(item, acc);
}

function itemExceedsAccumulatorLimits<T extends PartitionableTxItem>(
  acc: BatchAccumulator<T>,
  item: T,
  limits: TxWavePartitionLimits
): boolean {
  if (acc.items.length >= limits.maxPerStatement) return true;
  if (item.kind === 'write' && acc.writeCount >= limits.maxWritesPerStatement) {
    return true;
  }
  if (acc.boundValues + item.query.values.length > MAX_COMBINED_VALUES) {
    return true;
  }
  return (
    item.kind === 'read' &&
    acc.readWeight > 0 &&
    acc.readWeight + item.sqlWeight > MAX_COMBINED_SQL_WEIGHT
  );
}

function appendToAccumulator<T extends PartitionableTxItem>(
  acc: BatchAccumulator<T>,
  item: T
): void {
  acc.items.push(item);
  acc.boundValues += item.query.values.length;
  if (item.kind === 'read') {
    acc.readWeight += item.sqlWeight;
    return;
  }
  acc.writeCount += 1;
  acc.writeTables.add(item.writeTable);
  if (!item.appendOnlyInsert) acc.nonAppendWriteTables.add(item.writeTable);
  for (const table of item.readTables) acc.writeReadTables.add(table);
}

export function partitionTxWave<T extends PartitionableTxItem>(
  wave: readonly T[],
  limits: TxWavePartitionLimits
): T[][] {
  const batches: T[][] = [];
  let acc = emptyBatchAccumulator<T>();

  for (const item of wave) {
    if (
      acc.items.length > 0 &&
      (itemConflictsWithAccumulator(acc, item) ||
        itemExceedsAccumulatorLimits(acc, item, limits))
    ) {
      batches.push(acc.items);
      acc = emptyBatchAccumulator<T>();
    }
    appendToAccumulator(acc, item);
  }
  if (acc.items.length > 0) batches.push(acc.items);
  return batches;
}
