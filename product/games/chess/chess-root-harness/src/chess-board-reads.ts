import { readPuzzleBoardProbe } from '@product/chess-puzzle-harness/chess-puzzle-solve-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { ChessBoardProbe } from '@product/chess-board-core-shared/probe';
import { readGameSessionBoardProbe } from './chess-game-session-board';

export async function readShownChessBoard(
  s: ProductHarness,
  actor: string
): Promise<ChessBoardProbe | null> {
  return (
    (await readGameSessionBoardProbe(s, actor)) ??
    (await readPuzzleBoardProbe(s, actor))
  );
}

export async function readShownChessPromotion(
  s: ProductHarness,
  actor: string
): Promise<ChessBoardProbe['promotion']> {
  return (await readShownChessBoard(s, actor))?.promotion ?? null;
}
