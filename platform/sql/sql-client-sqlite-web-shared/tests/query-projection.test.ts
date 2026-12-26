import { expect, test } from 'bun:test';
import { QueryProjections } from '@platform/sql-client-sqlite-web-shared/query-projection';

function watch(version: string, base: string | null) {
  return {
    sql: 'SELECT * FROM saved',
    values: [],
    projection: {
      kind: 'watch' as const,
      base,
      version,
      program: { module: 'program-test.js', name: 'summary' },
    },
  };
}
test('the SQLite worker projects only changed rows, leaving move references and stored rows intact', async () => {
  const cache = new QueryProjections();
  const source = [
    { id: 1, value: 'full' },
    { id: 2, value: 'long' },
  ];
  const called: unknown[] = [];
  const mapper = async () => (row: Readonly<Record<string, unknown>>) => {
    called.push(row['id']);
    return { id: row['id'], value: String(row['value']).length };
  };
  expect(await cache.run(watch('a', null), async () => source, mapper)).toEqual(
    [
      { id: 1, value: 4 },
      { id: 2, value: 4 },
    ]
  );
  expect(source[0]?.value).toBe('full');
  expect(
    await cache.run(watch('b', 'a'), async () => [...source].reverse(), mapper)
  ).toEqual({
    base: 'a',
    length: 2,
    changes: [
      [0, 1],
      [1, 0],
    ],
  });
  expect(
    await cache.run(
      watch('c', 'b'),
      async () => [
        { id: 2, value: 'other' },
        { id: 1, value: 'full' },
      ],
      mapper
    )
  ).toEqual({ base: 'b', length: 2, changes: [[0, { id: 2, value: 5 }]] });
  expect(called).toEqual([1, 2, 2]);
});
test('missing, old and failing watch programs return rows for the client fallback', async () => {
  const cache = new QueryProjections();
  const rows = [{ id: 1, value: 'complete' }];
  expect(await cache.run(watch('a', null), async () => rows)).toEqual(rows);
  expect(
    await cache.run(
      watch('b', null),
      async () => rows,
      async () => undefined
    )
  ).toEqual(rows);
  expect(
    await cache.run(
      watch('c', null),
      async () => rows,
      async () => {
        throw new Error('offline');
      }
    )
  ).toEqual(rows);
});
