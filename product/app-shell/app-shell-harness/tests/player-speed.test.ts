import { expect, test } from 'bun:test';
import { budgetFailures, downloads, median, profiles } from './player-speed';

test('the first board charges actual compressed responses including worker files and repeat downloads', () => {
  expect(
    downloads([
      { path: '/index.html', bytes: 20 },
      { path: '/assets/chess-123.js', bytes: 32 },
      { path: '/assets/chess-123.js', bytes: 32 },
      { path: '/assets/game.css', bytes: 12 },
      { path: '/assets/font.woff2', bytes: 10 },
      { path: '/assets/icon.svg', bytes: 5 },
      { path: '/assets/music.mp3', bytes: 9 },
      { path: '/assets/sqlite3-123.wasm', bytes: 41 },
      { path: '/sql-workers/worker.js', bytes: 8 },
    ])
  ).toEqual({
    html: 20,
    js: 64,
    css: 12,
    fonts: 10,
    images: 5,
    database: 49,
    audio: 9,
    other: 0,
    total: 169,
  });
});

test('one noisy run does not hide a repeatable regression or a missing reading', () => {
  expect(median([12, 900, 10])).toBe(12);
  expect(budgetFailures({}, { bytes: 1 })).toEqual(['bytes']);
  expect(budgetFailures({ move: Number.NaN }, { move: 1 })).toEqual(['move']);
  expect(median([30, 10])).toBe(20);
  expect(() => median([])).toThrow();
  expect(() => median([1, Number.NaN, 3])).toThrow();
  for (const { limits } of profiles) {
    expect(budgetFailures(limits, limits)).toEqual([]);
    for (const [key, value] of Object.entries(limits)) {
      expect(budgetFailures({ ...limits, [key]: value + 1 }, limits)).toEqual([
        key,
      ]);
    }
  }
});
