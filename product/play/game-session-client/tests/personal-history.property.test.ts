// @io-wall-ok clock
import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  createPersonalIndex,
  findGames,
  type PersonalGame,
  type PersonalHistory,
  ratingTrend,
} from '@product/game-session-client/personal-history';
import fc from 'fast-check';

const sample = fc.record({
  game: fc.constantFrom('Board', 'Cards'),
  result: fc.constantFrom(
    'won' as const,
    'lost' as const,
    'draw' as const,
    'unscored' as const
  ),
  people: fc.uniqueArray(fc.constantFrom('a', 'b', 'c'), { minLength: 1 }),
  colour: fc.constantFrom('white', 'black', undefined),
  opening: fc.constantFrom('Italian Game', 'French Defense', undefined),
  clock: fc.constantFrom('3+2', '10+0', undefined),
  strength: fc.constantFrom('stronger', 'weaker', 'equal', undefined),
  timedOut: fc.boolean(),
  rating: fc.option(
    fc.record({
      pool: fc.constantFrom('rapid', 'blitz'),
      start: fc.integer({ min: 800, max: 2200 }),
      delta: fc.integer({ min: -30, max: 30 }),
    }),
    { nil: undefined }
  ),
  imported: fc.boolean(),
});
function count(rows: readonly PersonalGame[]) {
  return {
    played: rows.length,
    won: rows.filter((r) => r.result === 'won').length,
    lost: rows.filter((r) => r.result === 'lost').length,
    draw: rows.filter((r) => r.result === 'draw').length,
    flags: rows.filter((r) => r.result === 'lost' && r.timedOut).length,
    imported: rows.filter((r) => r.imported).length,
  };
}
function checkGames(
  subset: readonly PersonalGame[],
  view: PersonalHistory,
  key: string
) {
  for (const game of new Set(subset.map((r) => r.game))) {
    expect(view.together.get(key)?.get(game)).toEqual(
      count(subset.filter((r) => r.game === game))
    );
  }
}
function checkCounts(rows: readonly PersonalGame[], view: PersonalHistory) {
  expect(view.total).toEqual(count(rows));
  for (const by of [
    'game',
    'colour',
    'clock',
    'strength',
    'opening',
    'people',
    'pool',
  ] as const) {
    const values = (row: PersonalGame) =>
      by === 'people'
        ? row.people
        : [by === 'pool' ? row.rating?.pool : row[by]];
    const keys = new Set(
      rows.flatMap((row) => [...values(row)]).filter(Boolean)
    );
    expect(new Set(view.groups[by].keys())).toEqual(keys);
    for (const [key, total] of view.groups[by]) {
      const subset = rows.filter((row) => values(row).includes(key));
      expect(total).toEqual(count(subset));
      if (by === 'people') {
        checkGames(subset, view, key);
      }
      if (by === 'pool') {
        const net = subset.reduce((sum, r) => sum + (r.rating?.delta ?? 0), 0);
        expect(ratingTrend(rows, key)).toEqual({
          net,
          firstAt: subset[0]?.at,
          lastAt: subset.at(-1)?.at,
          values: subset.flatMap((r) => (r.rating ? [r.rating.start] : [])),
        });
      }
    }
  }
}
test('each update, correction and removal agrees with independent counts', () => {
  assertProperty(
    'personal history',
    fc.property(
      fc.array(sample, { minLength: 1, maxLength: 65 }),
      (samples) => {
        const games = samples.map((row, i) => ({
          ...row,
          id: String(i),
          at: i,
        }));
        const index = createPersonalIndex();
        for (const rows of [
          games.slice(1),
          games,
          games
            .slice(0, -1)
            .map((row) => ({ ...row, result: 'lost' as const })),
        ]) {
          const view = index.replace(rows);
          checkCounts(rows, view);
        }
      }
    ),
    { seed: 91733, numRuns: 80 }
  );
});
const game: PersonalGame = {
  id: '1',
  game: 'Board',
  result: 'lost',
  at: new Date(2026, 1, 12, 12).getTime(),
  people: ['a'],
  timedOut: true,
  opening: 'Italian Game',
  clock: '3+2',
  imported: true,
};
test('combine local calendar, game, result, name and opening, including imported records', () => {
  const view = createPersonalIndex().replace([game]);
  const names = new Map([['a', 'Chloé']]);
  expect(
    findGames(view, 'chloe 2026-02-12 board loss italian imported 3+2', names)
  ).toEqual([game]);
  expect(findGames(view, 'timeout', names)).toEqual([game]);
  expect(findGames(view, '2026-02-13', names)).toEqual([]);
  expect(findGames(view, 'win', names)).toEqual([]);
  expect(findGames(view, 'chloe', new Map())).toEqual([]);
});
test('10,000 games on a slow phone budget (6x CPU), warm open, finish and search', () => {
  const rows = Array.from({ length: 10000 }, (_, i) => ({
    ...game,
    id: String(i),
    at: game.at - i,
    people: [String(i % 60)],
  }));
  const index = createPersonalIndex();
  const first = index.replace(rows);
  const before = first.groups.people.get('2');
  const times = Array.from({ length: 7 }, () => {
    const started = performance.now();
    const view = index.replace([{ ...game, id: 'new' }, ...rows]);
    expect(view.groups.people.get('2')).toBe(before);
    expect(view.total.played).toBe(10001);
    expect(
      findGames(view, 'italian chloe', new Map([['a', 'Chloé']]))
    ).toHaveLength(1);
    return (performance.now() - started) * 6;
  });
  expect(times.sort((a, b) => a - b)[3]).toBeLessThan(300);
});
