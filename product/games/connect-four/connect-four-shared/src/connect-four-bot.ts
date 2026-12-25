import { present } from '@pkgs/assert-root-shared-ts/present';
import type { ConnectFour } from './connect-four';
import { connectFourTacticalColumns } from './connect-four-bot-tactics';
import {
  chooseSolvedColumn,
  type SolverColumnEvaluation,
  solveAllColumns,
} from './connect-four-solver';
import type { ConnectFourStep } from './connect-four-steps';
import { chooseVariantStep } from './connect-four-variant-bot';

export const BOT_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

const SEARCH_PROFILE = {
  medium: { maxDepth: 4, maxNodes: 8_000, useBook: false },
  hard: { maxDepth: 16, maxNodes: 90_000, useBook: true },
} as const;

export type DropEvaluation = SolverColumnEvaluation;

function usesClassicBitboard(game: ConnectFour): boolean {
  return (
    game.config.mode === 'classic' &&
    game.columns === 7 &&
    game.rows === 6 &&
    game.connect === 4 &&
    game.config.targetWins === 1
  );
}

export function evaluateDrops(
  game: ConnectFour,
  depth: 3 | 5 | 7 | 9 = 5
): DropEvaluation[] {
  if (!usesClassicBitboard(game)) return [];
  const maxNodes =
    depth >= 9 ? 90_000 : depth >= 7 ? 45_000 : depth >= 5 ? 24_000 : 8_000;
  return solveAllColumns(game, { maxDepth: depth, maxNodes });
}

export function chooseConnectFourColumn(
  game: ConnectFour,
  difficulty: BotDifficulty,
  random: () => number
): number | null {
  const candidates = connectFourTacticalColumns(game);
  if (candidates.length === 0) return null;
  if (difficulty === 'easy') {
    const index = Math.floor(random() * candidates.length);
    return present(
      candidates[Math.min(candidates.length - 1, Math.max(0, index))],
      'safe drop'
    );
  }
  return chooseSolvedColumn(game, candidates, SEARCH_PROFILE[difficulty]);
}

export function chooseConnectFourStep(
  game: ConnectFour,
  difficulty: BotDifficulty,
  random: () => number
): ConnectFourStep | null {
  if (usesClassicBitboard(game)) {
    const column = chooseConnectFourColumn(game, difficulty, random);
    return column === null ? null : { kind: 'drop', column };
  }
  return chooseVariantStep(game, difficulty, random);
}
