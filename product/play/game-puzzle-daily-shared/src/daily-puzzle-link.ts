import type { DailyPuzzleGame } from './daily-puzzle-games';

export const DAILY_PUZZLES_PATH = '/daily';

export const DAILY_PUZZLE_ARCHIVE_ROUTE = '/daily/:gameId';

export const DAILY_PUZZLE_ROUTE = '/daily/:gameId/:number';

export const LINKED_DAILY_PARAM = 'daily';

export function dailyPuzzleArchivePath(gameId: DailyPuzzleGame['id']): string {
  return `${DAILY_PUZZLES_PATH}/${encodeURIComponent(gameId)}`;
}

export function dailyPuzzlePath(
  gameId: DailyPuzzleGame['id'],
  number: number
): string {
  return `${dailyPuzzleArchivePath(gameId)}/${number}`;
}

export function dailyNumberOfParam(param: string | undefined): number | null {
  if (param === undefined || !/^[1-9]\d{0,5}$/.test(param)) return null;
  return Number(param);
}
