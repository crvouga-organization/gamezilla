import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import { moveUci } from '@product/chess-companion-shared/engine-move-code';
import {
  type EngineRun,
  EngineSearch,
  isMateScore,
} from '@product/chess-companion-shared/engine-search';
import { chooseChessMove } from './automated-move';
import { readChessPosition } from './chess-position';

const LIMITS = {
  medium: { depth: 3, nodes: 900 },
  hard: { depth: 8, nodes: 4_000 },
} as const;

export function chooseChessBotMove(
  position: string,
  difficulty: BotDifficulty,
  random: () => number
): string | null {
  const board = readChessPosition(position);
  if (!board || board.isGameOver()) return null;
  if (difficulty === 'easy')
    return chooseChessMove(position, random, difficulty)?.lan ?? null;

  const choice = searchChessReply(position, difficulty, () => random() < 0.3);
  return (
    choice?.alternative ??
    choice?.best ??
    chooseChessMove(position, random, difficulty)?.lan ??
    null
  );
}

export type ChessReply = {
  readonly best: string;
  readonly alternative: string | null;
};

// The worker can precompute both branches and leave the random draw to the caller.
export function searchChessReply(
  position: string,
  difficulty: 'medium' | 'hard',
  vary: () => boolean
): ChessReply | null {
  const engine = new EngineSearch(position);
  const limits = LIMITS[difficulty];
  const best = engine.best({ ...limits, without: 0 });
  if (!best || best.move === 0) return null;
  const move = moveUci(best.move);
  if (difficulty === 'medium' && !isMateScore(best.score) && vary())
    return { best: move, alternative: varyMedium(engine, best) };
  return { best: move, alternative: null };
}

function varyMedium(engine: EngineSearch, best: EngineRun): string {
  const alternative = engine.best({ ...LIMITS.medium, without: best.move });
  if (
    alternative &&
    alternative.move !== 0 &&
    alternative.score >= best.score - 35
  )
    return moveUci(alternative.move);
  return moveUci(best.move);
}
