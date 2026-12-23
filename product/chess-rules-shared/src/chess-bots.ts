import { moveUci } from '@platform/chess-companion-shared/engine-move-code';
import {
  type EngineRun,
  EngineSearch,
  isMateScore,
} from '@platform/chess-companion-shared/engine-search';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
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

  const engine = new EngineSearch(position);
  const limits = LIMITS[difficulty];
  const best = engine.best({ ...limits, without: 0 });
  if (!best || best.move === 0)
    return chooseChessMove(position, random, difficulty)?.lan ?? null;

  return difficulty === 'medium'
    ? varyMedium(engine, best, random)
    : moveUci(best.move);
}

function varyMedium(
  engine: EngineSearch,
  best: EngineRun,
  random: () => number
): string {
  if (!isMateScore(best.score) && random() < 0.3) {
    const alternative = engine.best({ ...LIMITS.medium, without: best.move });
    if (
      alternative &&
      alternative.move !== 0 &&
      alternative.score >= best.score - 35
    )
      return moveUci(alternative.move);
  }
  return moveUci(best.move);
}
