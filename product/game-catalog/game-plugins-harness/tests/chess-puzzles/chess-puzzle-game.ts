import { chessTurnGame } from '@product/chess-game-shared/chess-game';
import type { PuzzleGame } from '@product/game-puzzle-shared/puzzle-setup';

const puzzles = chessTurnGame.capabilities.puzzles;
if (puzzles === undefined) throw new Error('chess offers puzzles');

export const CHESS_PUZZLE_GAME: PuzzleGame = {
  rules: chessTurnGame.rules,
  puzzles,
};
