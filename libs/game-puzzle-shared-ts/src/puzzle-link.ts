export const PUZZLE_LINK_ROUTE = '/chess/puzzle/:puzzleId';

export const LINKED_PUZZLE_PARAM = 'puzzle';

export function puzzleLinkPath(puzzleId: string): string {
  return `/chess/puzzle/${encodeURIComponent(puzzleId)}`;
}

export function puzzleLink(origin: string | null, puzzleId: string): string {
  return `${origin ?? ''}${puzzleLinkPath(puzzleId)}`;
}

export function puzzleIdOfLink(link: string): string | null {
  const match = /\/chess\/puzzle\/([^/?#]+)/.exec(link);
  const encoded = match?.[1];
  if (encoded === undefined) return null;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

export function puzzleIdOfRouteParam(param: string): string {
  try {
    return decodeURIComponent(param);
  } catch {
    return '';
  }
}

export function puzzleLinkPathOf(link: string): string | null {
  const puzzleId = puzzleIdOfLink(link);
  return puzzleId === null ? null : puzzleLinkPath(puzzleId);
}

export const DAILY_PUZZLES_PATH = '/daily';

export const DAILY_PUZZLE_DAYS_ROUTE = '/daily/:gameId';

export const DAILY_PUZZLE_ROUTE = '/daily/:gameId/:number';

export const LINKED_DAILY_PARAM = 'daily';

export function dailyPuzzleDaysPath(gameId: string): string {
  return `${DAILY_PUZZLES_PATH}/${encodeURIComponent(gameId)}`;
}

export function dailyPuzzlePath(gameId: string, number: number): string {
  return `${dailyPuzzleDaysPath(gameId)}/${number}`;
}

export function dailyNumberOfParam(param: string | undefined): number | null {
  if (param === undefined || !/^[1-9]\d{0,5}$/.test(param)) return null;
  return Number(param);
}
