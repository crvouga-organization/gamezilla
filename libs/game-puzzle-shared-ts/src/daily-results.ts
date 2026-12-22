import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  dailyNumberOf,
  UTC_DAY_MS,
  utcDayOf,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { type PuzzleStars, solveStars } from './puzzle-stars';

export type DailyResultRow = {
  readonly id: string;
  readonly owner_id: string;
  readonly game_id: string;
  readonly day: number;
  readonly puzzle_id: string;
  readonly outcome: 'solved' | 'missed';
  readonly moves: number | null;
  readonly duration_ms: number | null;
  readonly hints: number | null;
  readonly stars: number | null;
  readonly started_at: string | null;
  readonly finished_at: string;
  readonly solved_at: string | null;
};

export const DAILY_GRACE_MS = 3_600_000;

type DayFacts = Pick<DailyResultRow, 'day' | 'started_at' | 'solved_at'>;

export function countsForDay(row: DayFacts): boolean {
  assert.ok(Number.isSafeInteger(row.day), 'a daily result needs a whole day');
  if (row.solved_at === null) return false;
  const solvedAt = Date.parse(row.solved_at);
  if (utcDayOf(solvedAt) === row.day) return true;
  return (
    row.started_at !== null &&
    utcDayOf(Date.parse(row.started_at)) === row.day &&
    solvedAt >= (row.day + 1) * UTC_DAY_MS &&
    solvedAt < (row.day + 1) * UTC_DAY_MS + DAILY_GRACE_MS
  );
}

export type DailyStreak = {
  readonly current: number;
  readonly best: number;
  readonly today: boolean;
};

export const NO_DAILY_STREAK: DailyStreak = {
  current: 0,
  best: 0,
  today: false,
};

export function dailyStreak(
  rows: readonly DayFacts[],
  today: number
): DailyStreak {
  assert.ok(Number.isSafeInteger(today), 'a streak needs a whole day');
  const days = [
    ...new Set(rows.filter(countsForDay).map((row) => row.day)),
  ].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let current = 0;
  for (const [index, day] of days.entries()) {
    run = index > 0 && days[index - 1] === day - 1 ? run + 1 : 1;
    if (run > best) best = run;
    if (day === today || day === today - 1) current = run;
  }
  assert.ok(current <= best, 'the current streak is one of the runs');
  return { current, best, today: days.includes(today) };
}

export type DailyScore = {
  readonly solved: boolean;
  readonly solvedLater: boolean;
  readonly counts: boolean;
  readonly stars: PuzzleStars | null;
  readonly moves: number | null;
  readonly durationMs: number | null;
};

const TIMED_TRY_LIMIT_MS = 7_200_000;

function starsOf(row: DailyResultRow): PuzzleStars | null {
  if (row.outcome !== 'solved') return null;
  if (row.stars === 1 || row.stars === 2 || row.stars === 3) return row.stars;
  return solveStars(row.hints ?? 0);
}

function durationOf(row: DailyResultRow): number | null {
  if (row.duration_ms !== null) return row.duration_ms;
  if (row.started_at === null) return null;
  const spent = Date.parse(row.finished_at) - Date.parse(row.started_at);
  return spent >= 0 && spent <= TIMED_TRY_LIMIT_MS ? spent : null;
}

export function dailyScore(row: DailyResultRow): DailyScore {
  const solved = row.outcome === 'solved';
  return {
    solved,
    solvedLater: !solved && row.solved_at !== null,
    counts: countsForDay(row),
    stars: starsOf(row),
    moves: row.moves,
    durationMs: durationOf(row),
  };
}

export type DailyStanding = {
  readonly number: number;
  readonly score: DailyScore | null;
  readonly game: DailyStreak;
  readonly overall: DailyStreak;
};

export function dailyStanding(
  rows: readonly DailyResultRow[],
  gameId: string,
  day: number,
  today: number
): DailyStanding {
  assert.nonEmptyString(gameId, 'a daily standing belongs to a game');
  const own = rows.filter((row) => row.game_id === gameId);
  const row = own.find((entry) => entry.day === day);
  return {
    number: dailyNumberOf(day),
    score: row === undefined ? null : dailyScore(row),
    game: dailyStreak(own, today),
    overall: dailyStreak(rows, today),
  };
}
