const PUZZLE_SOURCES = ['puzzle-packs', 'puzzle-feed'] as const;
export type PuzzleSource = (typeof PUZZLE_SOURCES)[number];

export const PUZZLE_MODES = {
  practice: [...PUZZLE_SOURCES, 'daily-puzzles'],
  challenges: ['sprint', 'survival'],
} as const;

export type PuzzlePracticeMode = (typeof PUZZLE_MODES.practice)[number];
export type PuzzleChallengeMode = (typeof PUZZLE_MODES.challenges)[number];
export type PuzzleMode = PuzzlePracticeMode | PuzzleChallengeMode;
