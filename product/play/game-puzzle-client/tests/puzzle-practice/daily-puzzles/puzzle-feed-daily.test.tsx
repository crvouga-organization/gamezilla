import { afterEach, expect, test } from 'bun:test';
import {
  dailyDayOf,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import { dailyDayEntries } from '@product/game-puzzle-client/daily-puzzle-archive-screen';
import { linkedDaily } from '@product/game-puzzle-client/daily-puzzle-link-screen';
import { dailyShareText } from '@product/game-puzzle-client/daily-result-text';
import {
  dailyPuzzleStanding,
  todaysPuzzle,
} from '@product/game-puzzle-client/puzzle-feed-daily';
import { PuzzleFeedDailySetup } from '@product/game-puzzle-client/puzzle-feed-daily-view';
import { attemptDailyLine } from '@product/game-puzzle-client/use-attempt-daily';
import type { DailyPuzzleGame } from '@product/game-puzzle-daily-shared/daily-puzzle-games';
import {
  type DailyResultRow,
  dailyStanding,
} from '@product/game-puzzle-daily-shared/daily-results';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { mount } from '../puzzle-feed/puzzle-feed-play-view-fixture';

afterEach(cleanup);

const GAME = 'example-game';
const daily = [{ firstNumber: 1, puzzleIds: ['a', 'b', 'c'] }];

function resultOf(
  number: number,
  change: Partial<DailyResultRow> = {}
): DailyResultRow {
  const day = dailyDayOf(number);
  const at = new Date(day * UTC_DAY_MS + 3_600_000).toISOString();
  return {
    id: `day-${number}`,
    owner_id: 'me',
    game_id: GAME,
    day,
    puzzle_id: 'a',
    outcome: 'solved',
    moves: 5,
    duration_ms: 72_000,
    hints: 0,
    stars: 3,
    started_at: at,
    finished_at: at,
    solved_at: at,
    ...change,
  };
}

const source = (today: number, rows: readonly DailyResultRow[] = []) => ({
  gameId: GAME,
  daily,
  today: dailyDayOf(today),
  rows,
});

test('the Daily Puzzle from a Puzzle Feed depends only on the day, even with partial local data', () => {
  expect(todaysPuzzle(source(1))?.id).toBe('a');
  expect(todaysPuzzle(source(2))?.id).toBe('b');
  expect(todaysPuzzle(source(4))?.id).toBe('a');
  expect(todaysPuzzle(source(0))).toBeNull();
  expect(todaysPuzzle({ ...source(1), daily: undefined })).toBeNull();
  expect(todaysPuzzle({ ...source(1), today: null })).toBeNull();
});

test('a finished puzzle knows the last day it was the daily puzzle', () => {
  const rows = [resultOf(1)];
  expect(dailyPuzzleStanding(source(2, rows), 'a')).toMatchObject({
    number: 1,
    score: { stars: 3, counts: true },
  });
  expect(dailyPuzzleStanding(source(2, rows), 'c')).toBeNull();
  expect(dailyPuzzleStanding(source(2, rows), 'other')).toBeNull();
});

test('setup protects pending play and routes resume, retry and replay to the same daily', () => {
  const starts: string[] = [];
  let shared = 0;
  const [pending, setPending] = createSignal<string | null>('b');
  const [rows, setRows] = createSignal<readonly DailyResultRow[]>([]);
  mount(
    () => (
      <PuzzleFeedDailySetup
        daily={{
          id: 'a',
          standing: dailyStanding(rows(), GAME, dailyDayOf(1), dailyDayOf(1)),
        }}
        blocked={pending() !== null && pending() !== 'a'}
        pendingPuzzle={pending()}
        available
        onStart={(id) => starts.push(id)}
        onShare={() => {
          shared += 1;
        }}
        onArchive={() => undefined}
      />
    ),
    390
  );
  const button = () => screen.getByTestId('puzzle-feed-daily');
  const share = () => screen.getByTestId('puzzle-feed-daily-share');
  const result = () => screen.getByTestId('puzzle-feed-daily-result');
  const dock = screen.getByRole('contentinfo');
  expect(dock.contains(button())).toBe(true);
  expect(dock.contains(share())).toBe(false);
  expect(button().hasAttribute('disabled')).toBe(true);
  setPending('a');
  flush();
  expect(button().textContent).toContain('Resume daily puzzle');
  fireEvent.click(button());
  setPending(null);
  flush();
  expect(button().textContent).toContain('Play daily puzzle');
  expect(screen.getByText('Daily Puzzle No. 1')).toBeTruthy();
  expect(result().textContent).toBe('Not played yet');
  expect(share().hasAttribute('disabled')).toBe(true);
  setRows([resultOf(1, { outcome: 'missed', stars: null, solved_at: null })]);
  flush();
  expect(button().textContent).toContain('Retry daily puzzle');
  expect(result().textContent).toBe('Not solved yet');
  setRows([resultOf(1)]);
  flush();
  expect(button().textContent).toContain('Replay daily puzzle');
  fireEvent.click(share());
  fireEvent.click(button());
  expect(starts).toEqual(['a', 'a']);
  expect(shared).toBe(1);
});

test('a missing board cannot spend a start', () => {
  mount(
    () => (
      <PuzzleFeedDailySetup
        daily={{
          id: 'a',
          standing: dailyStanding([], GAME, dailyDayOf(1), dailyDayOf(1)),
        }}
        blocked={false}
        pendingPuzzle={null}
        available={false}
        onStart={() => {
          throw new Error('missing board');
        }}
        onShare={() => undefined}
        onArchive={() => undefined}
      />
    ),
    390
  );
  const button = screen.getByTestId('puzzle-feed-daily');
  expect(button.hasAttribute('disabled')).toBe(true);
  fireEvent.click(button);
});

test('a shared result says the number, score and run and gives nothing away', () => {
  const rows = [1, 2, 3].map((number) => resultOf(number));
  const today = dailyDayOf(3);
  expect(
    dailyShareText('Sokoban', dailyStanding(rows, GAME, today, today))
  ).toBe('Sokoban daily puzzle No. 3\n★★★ · 5 moves · 1:12\n3 days in a row');
  const missed = resultOf(1, {
    outcome: 'missed',
    stars: null,
    moves: null,
    duration_ms: null,
    started_at: null,
    solved_at: null,
  });
  expect(
    dailyShareText(
      'Chess',
      dailyStanding([missed], GAME, dailyDayOf(1), dailyDayOf(1))
    )
  ).toBe('Chess daily puzzle No. 1\nNot solved yet');
});

test('the days list is newest first and marks an earlier day solved late as practice', () => {
  const late = new Date(dailyDayOf(3) * UTC_DAY_MS).toISOString();
  const entries = dailyDayEntries({
    rows: [
      resultOf(3),
      resultOf(1, { started_at: late, finished_at: late, solved_at: late }),
      resultOf(2, { game_id: 'other' }),
    ],
    gameId: GAME,
    today: dailyDayOf(3),
    shown: 30,
    locale: 'en',
  });
  expect(entries.map(({ number, state }) => [number, state])).toEqual([
    [3, 'solved'],
    [2, 'open'],
    [1, 'solved'],
  ]);
  expect(entries[0]?.date).toBe('Dec 3, 2026');
  expect(entries[0]?.result).toBe('3 stars · 5 moves · 1:12');
  expect(entries[2]?.result).toBe('3 stars · 5 moves · 1:12 · Practice');
});

test('a daily link opens its own day, and never a day to come', () => {
  const games: readonly DailyPuzzleGame[] = [
    { id: GAME, daily, source: 'puzzle-feed' },
  ];
  const open = (gameId: string, number: string, today: number | null = 5) =>
    linkedDaily(
      games,
      { gameId, number },
      today === null ? null : dailyDayOf(today)
    );
  expect(open(GAME, '2')).toMatchObject({ number: 2, puzzleId: 'b' });
  expect(open(GAME, '5')).toMatchObject({ number: 5, puzzleId: 'b' });
  expect(open(GAME, '6')).toEqual({ kind: 'upcoming' });
  expect(open(GAME, '0')).toEqual({ kind: 'unavailable' });
  expect(open('other-game', '2')).toEqual({ kind: 'unavailable' });
  expect(open(GAME, '2', null)).toEqual({ kind: 'opening' });
});

test('a solved daily says its run on its day and practice on any other', () => {
  const rows = [resultOf(1), resultOf(2)];
  const line = (number: number, today: number) =>
    attemptDailyLine(
      dailyStanding(rows, GAME, dailyDayOf(number), dailyDayOf(today)),
      dailyDayOf(today)
    );
  expect(line(2, 2)).toBe('Daily Puzzle No. 2 · 2 days in a row');
  expect(line(3, 3)).toBe('Daily Puzzle No. 3');
  expect(line(3, 9)).toBe('Daily Puzzle No. 3 · Practice');
});

test('daily puzzle guidance replaces its inner text element when availability changes so centered copy never shifts in place', () => {
  const [available, setAvailable] = createSignal(false);
  const [pending, setPending] = createSignal<string | null>(null);
  mount(
    () => (
      <PuzzleFeedDailySetup
        daily={{
          id: 'a',
          standing: dailyStanding([], GAME, dailyDayOf(1), dailyDayOf(1)),
        }}
        blocked={pending() !== null && pending() !== 'a'}
        pendingPuzzle={pending()}
        available={available()}
        onStart={() => undefined}
        onShare={() => undefined}
        onArchive={() => undefined}
      />
    ),
    390
  );
  const waiting = screen.getByText('Waiting for the daily puzzle to sync.');
  setAvailable(true);
  flush();
  const ready = screen.getByText("Solve today's puzzle to start a run.");
  expect(waiting.isConnected).toBe(false);
  expect(ready).not.toBe(waiting);
  setPending('other');
  flush();
  const blocked = screen.getByText('Finish your current puzzle first.');
  expect(ready.isConnected).toBe(false);
  expect(blocked).not.toBe(ready);
});
