import { expect, test } from 'bun:test';
import {
  mapSqlPerTable,
  querySqlChunks,
  retrySqlBounded,
  runSqlChunks,
} from '@platform/sql-shared/sql-batches';
import { sqlChunkCount } from '@platform/sql-shared/sql-limits';

function doubleValue(n: number): number {
  return n * 2;
}

test('SQL chunk counts include the final partial batch and reject invalid sizes even for no items', () => {
  expect(sqlChunkCount(0, 2)).toBe(0);
  expect(sqlChunkCount(4, 2)).toBe(2);
  expect(sqlChunkCount(5, 2)).toBe(3);
  expect(() => sqlChunkCount(0, 0)).toThrow('SQL chunkSize');
  expect(() => sqlChunkCount(-1, 2)).toThrow('SQL item count');
  expect(() => sqlChunkCount(1.5, 2)).toThrow('SQL item count');
});

test('runSqlChunks and querySqlChunks slice deterministically and reject tiny chunk sizes', async () => {
  const seen: number[][] = [];
  await runSqlChunks(
    Array.from({ length: 25 }, (_, i) => i),
    10,
    async (chunk) => {
      seen.push([...chunk]);
    }
  );
  expect(seen.map((c) => c.length)).toEqual([10, 10, 5]);

  const queried = await querySqlChunks(
    Array.from({ length: 12 }, (_, i) => i),
    10,
    async (chunk) => chunk.map(doubleValue)
  );
  expect(queried).toHaveLength(12);
  expect(queried[11]).toBe(22);

  await expect(runSqlChunks([1, 2], 1, async () => {})).rejects.toThrow(
    'SQL chunkSize'
  );
  await expect(runSqlChunks([1, 2], 0, async () => {})).rejects.toThrow(
    'SQL chunkSize'
  );
  await expect(runSqlChunks([1, 2], 2.5, async () => {})).rejects.toThrow(
    'SQL chunkSize'
  );
  await expect(querySqlChunks([1, 2], 1, async () => [])).rejects.toThrow(
    'SQL chunkSize'
  );
  await expect(querySqlChunks([1, 2], 0, async () => [])).rejects.toThrow(
    'SQL chunkSize'
  );
});

test('mapSqlPerTable preserves order', async () => {
  const out = await mapSqlPerTable(['a', 'b', 'c'], async (t) => `${t}:ok`);
  expect(out).toEqual(['a:ok', 'b:ok', 'c:ok']);
});

test('retrySqlBounded stops on done, returns undefined when exhausted and rejects invalid limits', async () => {
  const found = await retrySqlBounded(5, async (i) =>
    i === 2 ? { done: true, value: 'ok' } : { done: false }
  );
  expect(found).toBe('ok');
  const exhausted = await retrySqlBounded(3, async () => ({ done: false }));
  expect(exhausted).toBeUndefined();
  await expect(
    retrySqlBounded(0, async () => ({ done: false }))
  ).rejects.toThrow('maxAttempts');
});
