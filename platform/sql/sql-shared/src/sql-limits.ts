import { assert } from '@platform/assert-shared/singleton';

const MIN_SQL_CHUNK_SIZE = 2;
export const MAX_BOUND_VALUES = 32766;

assert.ok(
  MAX_BOUND_VALUES >= 1,
  'MAX_BOUND_VALUES must allow at least one bound value'
);

export function sqlChunkCount(itemCount: number, chunkSize: number): number {
  assert.nonNegativeInteger(itemCount, 'SQL item count must be non-negative');
  assert.positiveInteger(
    chunkSize,
    `SQL chunkSize must be an integer >= ${String(MIN_SQL_CHUNK_SIZE)}`
  );
  assert.ok(
    chunkSize >= MIN_SQL_CHUNK_SIZE,
    `SQL chunkSize must be an integer >= ${String(MIN_SQL_CHUNK_SIZE)}`
  );
  return Math.ceil(itemCount / chunkSize);
}
