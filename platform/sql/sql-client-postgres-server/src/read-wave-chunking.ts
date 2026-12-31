import { assert } from '@platform/assert-shared/singleton';
import type { Sql } from '@platform/sql-shared/sql';
import {
  estimateReadWeight,
  HEAVY_READ_WEIGHT,
  MAX_COMBINED_SQL_WEIGHT,
  readSqlWeight,
} from './read-weight';

const MAX_COMBINED_VALUES = 2_000;

export type ChunkableRead = {
  readonly query: Sql<Record<string, unknown>>;
  readonly companion?:
    | { readonly query: Sql<Record<string, unknown>> }
    | undefined;
};

type WeightedChunk<T extends ChunkableRead> = {
  readonly items: T[];
  boundValues: number;
  sqlWeight: number;
  balanceWeight: number;
};

type WeightedRead<T extends ChunkableRead> = {
  readonly item: T;
  readonly index: number;
  readonly values: number;
  readonly sqlWeight: number;
  readonly balanceWeight: number;
};

type Packing = {
  readonly level: 'balanceWeight' | 'sqlWeight';
  readonly targetChunks: number;
  readonly maxPerStatement: number;
};

function chooseChunk<T extends ChunkableRead>(
  buckets: readonly WeightedChunk<T>[],
  entry: WeightedRead<T>,
  { level, maxPerStatement }: Packing
): WeightedChunk<T> | undefined {
  let chosen: WeightedChunk<T> | undefined;
  for (const bucket of buckets) {
    if (bucket.items.length >= maxPerStatement) continue;
    if (bucket.boundValues + entry.values > MAX_COMBINED_VALUES) continue;
    if (
      bucket.items.length > 0 &&
      bucket.sqlWeight + entry.sqlWeight > MAX_COMBINED_SQL_WEIGHT
    ) {
      continue;
    }
    if (
      chosen === undefined ||
      bucket[level] < chosen[level] ||
      (bucket[level] === chosen[level] &&
        bucket.items.length < chosen.items.length)
    ) {
      chosen = bucket;
    }
  }
  return chosen;
}

function chunkSequentially<T extends ChunkableRead>(
  weighted: readonly WeightedRead<T>[],
  chunkLimit: number
): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let boundValues = 0;
  let sqlWeight = 0;
  for (const entry of weighted) {
    if (
      current.length > 0 &&
      (current.length >= chunkLimit ||
        boundValues + entry.values > MAX_COMBINED_VALUES ||
        sqlWeight + entry.sqlWeight > MAX_COMBINED_SQL_WEIGHT)
    ) {
      chunks.push(current);
      current = [];
      boundValues = 0;
      sqlWeight = 0;
    }
    current.push(entry.item);
    boundValues += entry.values;
    sqlWeight += entry.sqlWeight;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function chunkByWeight<T extends ChunkableRead>(
  weighted: readonly WeightedRead<T>[],
  packing: Packing
): T[][] {
  const { level, targetChunks } = packing;
  assert.positiveInteger(
    targetChunks,
    'read wave targetChunks must be a positive integer'
  );
  const buckets: WeightedChunk<T>[] = Array.from(
    { length: targetChunks },
    () => ({
      items: [],
      boundValues: 0,
      sqlWeight: 0,
      balanceWeight: 0,
    })
  );
  const ordered = [...weighted].sort(
    (a, b) => b[level] - a[level] || a.index - b.index
  );
  for (const entry of ordered) {
    const bucket = chooseChunk(buckets, entry, packing);
    if (bucket !== undefined) {
      bucket.items.push(entry.item);
      bucket.boundValues += entry.values;
      bucket.sqlWeight += entry.sqlWeight;
      bucket.balanceWeight += entry.balanceWeight;
    } else {
      buckets.push({
        items: [entry.item],
        boundValues: entry.values,
        sqlWeight: entry.sqlWeight,
        balanceWeight: entry.balanceWeight,
      });
    }
  }
  return buckets
    .filter((bucket) => bucket.items.length > 0)
    .map((bucket) => bucket.items);
}

export function chunkReadWave<T extends ChunkableRead>(
  wave: readonly T[],
  lanes: number,
  maxPerStatement: number
): T[][] {
  assert.positiveInteger(lanes, 'read wave lanes must be a positive integer');
  assert.positiveInteger(
    maxPerStatement,
    'read wave maxPerStatement must be a positive integer'
  );
  if (wave.length <= lanes) return wave.map((item) => [item]);
  const weighted: WeightedRead<T>[] = wave.map((item, index) => ({
    item,
    index,
    values:
      item.query.values.length + (item.companion?.query.values.length ?? 0),
    sqlWeight: readSqlWeight(item.query.sql),
    balanceWeight: estimateReadWeight(item.query),
  }));
  const totalSqlWeight = weighted.reduce(
    (sum, entry) => sum + entry.sqlWeight,
    0
  );
  const targetChunks = Math.max(
    lanes,
    Math.ceil(wave.length / maxPerStatement),
    Math.ceil(totalSqlWeight / MAX_COMBINED_SQL_WEIGHT)
  );
  assert.positiveInteger(
    targetChunks,
    'read wave targetChunks must be a positive integer'
  );
  const chunkLimit = Math.min(
    maxPerStatement,
    Math.ceil(wave.length / targetChunks)
  );
  if (!weighted.some((entry) => entry.balanceWeight >= HEAVY_READ_WEIGHT)) {
    return chunkSequentially(weighted, chunkLimit);
  }
  const lanesOf = (level: Packing['level']) =>
    chunkByWeight(weighted, { level, targetChunks, maxPerStatement });
  const evenlyBusy = lanesOf('balanceWeight');
  if (evenlyBusy.length <= targetChunks) return evenlyBusy;
  const evenlyLong = lanesOf('sqlWeight');
  return evenlyLong.length < evenlyBusy.length ? evenlyLong : evenlyBusy;
}
