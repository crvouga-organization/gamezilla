import { expect, test } from 'bun:test';
import {
  mapSqlPerTable,
  querySqlChunks,
  retrySqlBounded,
  runSqlChunks,
} from '@pkgs/sql-root-shared-ts/sql-batches';

function doubleValue(n: number): number {
  return n * 2;
}

test('runSqlChunks and querySqlChunks slice deterministically and reject tiny chunk sizes', async () => {
  const seen: number[][] = [];
  await runSqlChunks(
    Array.from({ length: 25 }, (_, i) => i),
    10,
    (chunk) => {
      seen.push([...chunk]);
      return Promise.resolve();
    }
  );
  expect(seen.map((c) => c.length)).toEqual([10, 10, 5]);

  const queried = await querySqlChunks(
    Array.from({ length: 12 }, (_, i) => i),
    10,
    (chunk) => Promise.resolve(chunk.map(doubleValue))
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
  await expect(
    querySqlChunks([1, 2], 1, () => Promise.resolve([]))
  ).rejects.toThrow('SQL chunkSize');
  await expect(
    querySqlChunks([1, 2], 0, () => Promise.resolve([]))
  ).rejects.toThrow('SQL chunkSize');
});

test('mapSqlPerTable preserves order', async () => {
  const out = await mapSqlPerTable(['a', 'b', 'c'], (t) =>
    Promise.resolve(`${t}:ok`)
  );
  expect(out).toEqual(['a:ok', 'b:ok', 'c:ok']);
});

test('retrySqlBounded stops on done, returns undefined when exhausted and rejects invalid limits', async () => {
  const found = await retrySqlBounded(5, (i) =>
    Promise.resolve(i === 2 ? { done: true, value: 'ok' } : { done: false })
  );
  expect(found).toBe('ok');
  const exhausted = await retrySqlBounded(3, () =>
    Promise.resolve({ done: false })
  );
  expect(exhausted).toBeUndefined();
  await expect(
    retrySqlBounded(0, () => Promise.resolve({ done: false }))
  ).rejects.toThrow('maxAttempts');
});
