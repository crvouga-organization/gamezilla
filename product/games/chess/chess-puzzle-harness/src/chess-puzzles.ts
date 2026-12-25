export type HarnessChessPuzzle = {
  readonly id: string;
  readonly rating: number;
  readonly moves: string;
  readonly humanUci: readonly string[];
};

export const HARNESS_CHESS_PUZZLE_MATE_IN_2: HarnessChessPuzzle = {
  id: '01Xbe',
  rating: 1560,
  moves: 'g3h4 g6g5 h4g3 a2g2',
  humanUci: ['g6g5', 'a2g2'],
};

export const HARNESS_CHESS_FIXTURES_DIR = `${import.meta.dirname}/../fixtures`;
