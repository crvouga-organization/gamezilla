import { DAILY_PUZZLE_SCREEN } from '@product/game-puzzle-shared/play-attr';

export const PUZZLE_SCREEN = {
  puzzleFeed: 'puzzle',
  daily: DAILY_PUZZLE_SCREEN,
  sprint: 'puzzle-sprint',
  survival: 'puzzle-survival',
  stats: 'stats',
  review: 'stats-review',
} as const;

export type PuzzlePlayMode =
  | typeof PUZZLE_SCREEN.puzzleFeed
  | typeof PUZZLE_SCREEN.daily;
