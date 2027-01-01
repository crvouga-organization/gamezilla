export const SETTLED_IMMUTABLE_KEYS = [
  'outcome',
  'reason',
  'winners',
  'fen',
  'pgn',
  'turn',
  'white_ms',
  'black_ms',
  'red_ms',
  'blue_ms',
  'clock_at_ms',
  'paused_at_ms',
] as const;

export const RATING_DIFF_KEYS = [
  'white_rating_diff',
  'black_rating_diff',
  'red_rating_diff',
  'blue_rating_diff',
] as const;
