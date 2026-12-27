import { expect, test } from 'bun:test';
import {
  assertDailyPuzzles,
  type DailyPuzzles,
  dailyDayOf,
  dailyNumberOf,
  dailyPuzzleIdOf,
  dealShelves,
  FIRST_DAILY_DAY,
  lastDailyDayOf,
  numberedShelf,
  utcDayOf,
} from '@platform/turn-game-shared/daily-puzzles';

const DAILY: DailyPuzzles = [
  { firstNumber: 1, puzzleIds: ['a', 'b', 'c'] },
  { firstNumber: 6, puzzleIds: ['d', 'a'] },
];
const day = (number: number) => dailyDayOf(number);

test('the puzzle of the day changes at midnight UTC and not a moment earlier', () => {
  const midnight = Date.UTC(2026, 11, 2);
  expect(dailyPuzzleIdOf(DAILY, utcDayOf(midnight - 1))).toBe('a');
  expect(dailyPuzzleIdOf(DAILY, utcDayOf(midnight))).toBe('b');
  expect(dailyPuzzleIdOf(DAILY, utcDayOf(midnight + 86_399_999))).toBe('b');
  expect(dailyNumberOf(utcDayOf(midnight))).toBe(2);
});

test('there is no daily puzzle before the first day', () => {
  expect(dailyPuzzleIdOf(DAILY, FIRST_DAILY_DAY - 1)).toBeNull();
  expect(lastDailyDayOf(DAILY, 'a', FIRST_DAILY_DAY - 1)).toBeNull();
});

test('a season starts over when it runs out and a later season takes its place', () => {
  const ids = Array.from({ length: 9 }, (_, i) =>
    dailyPuzzleIdOf(DAILY, day(i + 1))
  );
  expect(ids).toEqual(['a', 'b', 'c', 'a', 'b', 'd', 'a', 'd', 'a']);
});

test('adding a season leaves every earlier day as it was', () => {
  const longer: DailyPuzzles = [...DAILY, { firstNumber: 9, puzzleIds: ['z'] }];
  for (let number = 1; number < 9; number += 1)
    expect(dailyPuzzleIdOf(longer, day(number))).toBe(
      dailyPuzzleIdOf(DAILY, day(number))
    );
  expect(dailyPuzzleIdOf(longer, day(9))).toBe('z');
});

test('a puzzle knows the last day it was the daily puzzle, never a day to come', () => {
  for (let today = 1; today <= 12; today += 1) {
    for (const id of ['a', 'b', 'c', 'd', 'unknown']) {
      const days = Array.from({ length: today }, (_, i) => day(i + 1)).filter(
        (each) => dailyPuzzleIdOf(DAILY, each) === id
      );
      expect(lastDailyDayOf(DAILY, id, day(today))).toBe(days.at(-1) ?? null);
    }
  }
});

test('shelves are dealt one puzzle at a time so neighbouring days differ', () => {
  expect(numberedShelf('easy', 2)).toEqual(['easy-01', 'easy-02']);
  expect(dealShelves([numberedShelf('easy', 2), ['x']])).toEqual([
    'easy-01',
    'x',
    'easy-02',
  ]);
});

test('dailyNumberOf and dailyDayOf refuse non-whole days', () => {
  for (const bad of [Number.NaN, 1.5, Number.POSITIVE_INFINITY]) {
    expect(() => dailyNumberOf(bad)).toThrow(
      'a daily puzzle day must be whole'
    );
    expect(() => dailyDayOf(bad)).toThrow(
      'a daily puzzle number must be whole'
    );
  }
});

test('registration refuses a calendar that could change or repeat a day', () => {
  expect(() => assertDailyPuzzles('g', DAILY)).not.toThrow();
  const refused: readonly DailyPuzzles[] = [
    [],
    [{ firstNumber: 2, puzzleIds: ['a'] }],
    [{ firstNumber: 1, puzzleIds: [] }],
    [{ firstNumber: 1, puzzleIds: ['a', 'a'] }],
    [DAILY[0], DAILY[0]].flatMap((season) => season ?? []),
  ];
  for (const daily of refused)
    expect(() => assertDailyPuzzles('g', daily)).toThrow('g: ');
});
