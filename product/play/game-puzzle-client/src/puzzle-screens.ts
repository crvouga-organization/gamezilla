export const PUZZLE_SCREEN = {
  puzzleFeed: 'puzzle',
  daily: 'puzzle-daily',
  sprint: 'puzzle-sprint',
  survival: 'puzzle-survival',
  stats: 'stats',
  review: 'stats-review',
} as const;

export type PuzzlePlayMode =
  | typeof PUZZLE_SCREEN.puzzleFeed
  | typeof PUZZLE_SCREEN.daily;
