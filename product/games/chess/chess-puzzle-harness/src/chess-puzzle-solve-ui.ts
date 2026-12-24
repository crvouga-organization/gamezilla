import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { Handles } from '@product/test-ids-shared/handles';
import { ChessBoardFlows } from '@product/chess-board-core-shared/flows';
import type { ChessBoardProbe } from '@product/chess-board-core-shared/probe';
import {
  chessBoardLayerTestId,
  chessBoardPromotionTestId,
  parseChessBoardPaint,
} from '@product/chess-board-core-shared/probe';
import type { Square } from '@product/chess-board-core-shared/types';
import { Chess } from 'chess.js';
import { checkedSquare, squaresOfUci } from './uci-squares';

const WAIT_MS = 15_000;

async function puzzleBoard(
  s: ProductHarness,
  actorId: string
): Promise<ChessBoardFlows> {
  const ui = await actorUi(s, actorId);
  return new ChessBoardFlows(ui, Handles.chessPuzzleBoard);
}

async function puzzleBoardForMove(
  s: ProductHarness,
  actorId: string
): Promise<ChessBoardFlows> {
  return puzzleBoard(s, actorId);
}

export async function readPuzzleBoardProbe(
  s: ProductHarness,
  actorId: string
): Promise<ChessBoardProbe | null> {
  try {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.chessPuzzleBoardFrame).layout();
    await ui.get(Handles.chessPuzzleBoard).layout();
    return await (await puzzleBoard(s, actorId)).readProbe();
  } catch {
    return null;
  }
}

export async function readPuzzleBoardFen(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  return (await readPuzzleBoardProbe(s, actorId))?.fen ?? null;
}

export async function readPuzzleBoardPieceAt(
  s: ProductHarness,
  actorId: string,
  square: Square
): Promise<string | null> {
  const fen = await readPuzzleBoardFen(s, actorId);
  if (fen === null) return null;
  const piece = new Chess(fen).get(square);
  return piece ? `${piece.color}${piece.type}` : null;
}

export async function isPuzzleBoardInteractive(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return (await readPuzzleBoardProbe(s, actorId))?.interactive ?? false;
}

export async function dragPuzzleUci(
  s: ProductHarness,
  actorId: string,
  uci: string
): Promise<void> {
  const squares = squaresOfUci(uci);
  const board = await puzzleBoardForMove(s, actorId);
  await board.drag(squares.from, squares.to);
}

export async function tapPuzzleUci(
  s: ProductHarness,
  actorId: string,
  uci: string
): Promise<void> {
  const squares = squaresOfUci(uci);
  const board = await puzzleBoardForMove(s, actorId);
  await board.tapSquare(squares.from);
  await board.tapSquare(squares.to);
}

export async function pickUpPuzzlePieceAt(
  s: ProductHarness,
  actorId: string,
  square: Square
): Promise<void> {
  const board = await puzzleBoardForMove(s, actorId);
  await board.tapSquare(square);
}

export async function readPuzzleBoardDestinations(
  s: ProductHarness,
  actorId: string
): Promise<readonly Square[]> {
  const ui = await actorUi(s, actorId);
  const layer = ui.get(
    chessBoardLayerTestId(Handles.chessPuzzleBoard, 'squares')
  );
  const paint = parseChessBoardPaint(await layer.text());
  return paint
    .flatMap((token) => {
      const match = /^(?:dot|ring)@([a-h][1-8])$/.exec(token);
      const square = match?.[1];
      return square === undefined ? [] : [checkedSquare(square, token)];
    })
    .sort();
}

export async function pickPuzzlePromotion(
  s: ProductHarness,
  actorId: string,
  piece: 'q' | 'r' | 'b' | 'n'
): Promise<void> {
  const ui = await actorUi(s, actorId);
  await ui
    .get(chessBoardPromotionTestId(Handles.chessPuzzleBoard, piece))
    .tap({ timeoutMs: WAIT_MS });
}
