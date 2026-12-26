import { assert } from '@platform/assert-shared/singleton';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import {
  type EntityTables,
  isPackedTables,
  type MergeTables,
  tableCounts,
} from '@platform/sync-engine-wire-client/query-wire-response';

export const MERGE_WRITE_CHUNK_ROWS = 64;

export function mergeRowCount(tables: MergeTables): number {
  return isPackedTables(tables)
    ? tables.rowCount
    : tableCounts(tables).rowCount;
}

export function chunkEntityTables(
  tables: EntityTables,
  maxRows: number
): EntityTables[] {
  const chunks: EntityTables[] = [];
  let current: Record<string, QueryRow[]> = {};
  let count = 0;
  const flush = (): void => {
    if (count === 0) return;
    chunks.push(current);
    current = {};
    count = 0;
  };
  for (const [table, rows] of Object.entries(tables)) {
    for (const row of rows) {
      const bucket = current[table] ?? [];
      bucket.push(row);
      current[table] = bucket;
      count += 1;
      if (count >= maxRows) flush();
    }
  }
  flush();
  return chunks;
}

export function sliceEntityTables(
  tables: EntityTables,
  offset: number,
  limit: number
): EntityTables {
  const sliced: Record<string, QueryRow[]> = {};
  let seen = 0;
  for (const [table, rows] of Object.entries(tables)) {
    const next = seen + rows.length;
    if (next <= offset || seen >= offset + limit) {
      seen = next;
      continue;
    }
    const start = Math.max(0, offset - seen);
    const end = Math.min(rows.length, offset + limit - seen);
    sliced[table] = rows.slice(start, end);
    seen = next;
  }
  return sliced;
}

export function assertMergeRowIds(tables: EntityTables): void {
  for (const [table, rows] of Object.entries(tables)) {
    for (const row of rows) {
      const id = row['id'];
      if (typeof id !== 'string' || id.length === 0) {
        assert.fail(`${table}: row id required`);
      }
    }
  }
}
