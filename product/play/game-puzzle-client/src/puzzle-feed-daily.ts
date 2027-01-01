import {
  type DailyPuzzles,
  dailyPuzzleIdOf,
  lastDailyDayOf,
} from '@platform/turn-game-shared/daily-puzzles';
import {
  type DailyResultRow,
  type DailyStanding,
  dailyStanding,
} from '@product/game-puzzle-daily-shared/daily-results';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { useDailyResults, useUtcToday } from './use-daily-results';

export type PuzzleFeedDaily = {
  readonly id: string;
  readonly standing: DailyStanding;
};

type DailySource = {
  readonly gameId: string;
  readonly daily: DailyPuzzles | undefined;
  readonly today: number | null;
  readonly rows: readonly DailyResultRow[];
};

export function todaysPuzzle(source: DailySource): PuzzleFeedDaily | null {
  const { gameId, daily, today, rows } = source;
  if (daily === undefined || today === null) return null;
  const id = dailyPuzzleIdOf(daily, today);
  return id === null
    ? null
    : { id, standing: dailyStanding(rows, gameId, today, today) };
}

function dailyAppearance(
  daily: DailyPuzzles | undefined,
  today: number | null,
  puzzleId: string | null
) {
  if (daily === undefined || today === null || puzzleId === null) return null;
  const day = lastDailyDayOf(daily, puzzleId, today);
  return day === null ? null : { day, today };
}

export function dailyPuzzleStanding(
  source: DailySource,
  puzzleId: string | null
): DailyStanding | null {
  const date = dailyAppearance(source.daily, source.today, puzzleId);
  return (
    date && dailyStanding(source.rows, source.gameId, date.day, date.today)
  );
}

function useDailySource(): Accessor<DailySource> {
  const { gameId, game } = usePuzzleGame();
  const today = useUtcToday();
  const results = useDailyResults();
  return () => ({
    gameId,
    daily: game.puzzles.daily,
    today: today(),
    rows: results.rows(),
  });
}

export function useDailyPuzzle(
  resume: Accessor<string | null>
): Accessor<PuzzleFeedDaily | null> {
  const source = useDailySource();
  return createMemo(() => {
    const id = resume();
    if (id !== null) {
      const standing = dailyPuzzleStanding(source(), id);
      if (standing) return { id, standing };
    }
    return todaysPuzzle(source());
  });
}

export function useDailyPuzzleStanding(
  puzzleId: Accessor<string | null>
): Accessor<DailyStanding | null> {
  const { gameId, game } = usePuzzleGame();
  const today = useUtcToday();
  const appearance = createMemo(() =>
    dailyAppearance(game.puzzles.daily, today(), puzzleId())
  );
  const results = useDailyResults(() => appearance() !== null);
  return createMemo(() => {
    const date = appearance();
    return date && dailyStanding(results.rows(), gameId, date.day, date.today);
  });
}
