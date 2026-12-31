export const EIGHT_MOVES = [
  ['e2', 'e4'],
  ['e7', 'e5'],
  ['g1', 'f3'],
  ['b8', 'c6'],
  ['f1', 'c4'],
  ['g8', 'f6'],
  ['d2', 'd3'],
  ['f8', 'c5'],
] as const;

export type BoardMove = (typeof EIGHT_MOVES)[number];
