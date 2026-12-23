import type { DailyGame } from './daily-games';

export const DAILY_PUZZLES_PATH = '/daily';

export const DAILY_PUZZLE_DAYS_ROUTE = '/daily/:gameId';

export const DAILY_PUZZLE_ROUTE = '/daily/:gameId/:number';

export const LINKED_DAILY_PARAM = 'daily';

export function dailyPuzzleDaysPath(gameId: DailyGame['id']): string {
  return `${DAILY_PUZZLES_PATH}/${encodeURIComponent(gameId)}`;
}

export function dailyPuzzlePath(
  gameId: DailyGame['id'],
  number: number
): string {
  return `${dailyPuzzleDaysPath(gameId)}/${number}`;
}

export function dailyNumberOfParam(param: string | undefined): number | null {
  if (param === undefined || !/^[1-9]\d{0,5}$/.test(param)) return null;
  return Number(param);
}
