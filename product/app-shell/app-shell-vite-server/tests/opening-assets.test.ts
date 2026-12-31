import { expect, test } from 'bun:test';
import { openingFiles } from '@product/app-shell-vite-server/offline-play';

test('the shipped January sample matches a direct count of the PGN move text', () => {
  const files = openingFiles();
  expect(files).toHaveLength(256);
  expect(files[28]?.name).toBe('chess-book-28-74be2f80c76f.json');
  for (const { name, data } of files) {
    expect(name).toMatch(/^chess-book-\d+-[0-9a-f]{12}\.json$/);
    expect(data.length).toBeLessThan(8192);
  }
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';
  const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -';
  const moves = (id: number, key: string) => {
    const data: unknown = JSON.parse(files[id]?.data ?? 'null');
    if (!data || typeof data !== 'object') throw new Error('missing bucket');
    return Reflect.get(data, key);
  };
  expect(moves(28, start)).toContainEqual(['e2e4', 36889, 2279, 33320]);
  expect(moves(131, e4)).toContainEqual(['c7c5', 5183, 341, 5942]);
  expect(moves(131, e4)).toContainEqual(['e7e5', 17316, 1040, 14469]);
});
