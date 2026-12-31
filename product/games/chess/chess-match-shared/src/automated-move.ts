import { present } from '@platform/assert-shared/present';
import type { Random } from '@platform/uuid-shared/create-id';
import {
  movePromotion,
  moveTo,
  moveUci,
} from '@product/chess-companion-shared/engine-move-code';
import {
  engineLegalMoves,
  hasLegalMove,
  isCapture,
} from '@product/chess-companion-shared/engine-moves';
import { QUEEN } from '@product/chess-companion-shared/engine-piece';
import { EnginePosition } from '@product/chess-companion-shared/engine-position';
import { isChess960 } from '@product/chess-rules-shared/chess960-position';
import type { Chess, Move, Square } from 'chess.js';
import { playablePosition } from './chess-position';

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const SQUARE_TEXT = /^[a-h][1-8]$/;

function isSquare(text: string): text is Square {
  return SQUARE_TEXT.test(text);
}

function captureValue(game: Chess, san: string): number {
  if (!san.includes('x')) return 0;
  const target = /[a-h][1-8](?==|[+#]|$)/.exec(san)?.[0];
  if (target === undefined || !isSquare(target)) {
    throw new Error(`Invalid capture: ${san}`);
  }
  return VALUE[game.get(target)?.type ?? 'p'] ?? 0;
}

const NOISE = { easy: 12, medium: 1, hard: 0.5 } as const;

export function chooseChessMove(
  fen: string,
  random: Random,
  strength: keyof typeof NOISE = 'medium'
): Move | null {
  const game = playablePosition(fen);
  if (!game) return null;
  const moves = game.moves();
  if (moves.length === 0) return null;
  const scored = moves.map((san) => ({
    san,
    score:
      captureValue(game, san) +
      (san.includes('=Q') ? 8 : 0) +
      (san.includes('#') ? 100 : 0) +
      random() * NOISE[strength],
  }));
  const best = Math.max(...scored.map((candidate) => candidate.score));
  const finalists = scored
    .filter((candidate) => candidate.score === best)
    .map((candidate) => {
      const move = game.move(candidate.san);
      game.undo();
      return move;
    });
  finalists.sort((a, b) => (a.lan < b.lan ? -1 : a.lan > b.lan ? 1 : 0));
  return finalists[0] ?? null;
}

const ENGINE_VALUE = [1, 1, 3, 3, 5, 9, 0];

/** The same choice as `chooseChessMove`, over moves that include Chess960 castling. */
function chooseChess960Action(
  position: string,
  random: Random,
  strength: keyof typeof NOISE
): string | null {
  if (playablePosition(position) === null) return null;
  const board = new EnginePosition(position);
  const scored = engineLegalMoves(board).map((move) => {
    const taken = Math.abs(board.squares[moveTo(move)] ?? 0);
    const capture = isCapture(board, move) ? (ENGINE_VALUE[taken] ?? 0) : 0;
    const queens = movePromotion(move) === QUEEN ? 8 : 0;
    board.make(move);
    const mates = board.inCheck() && !hasLegalMove(board) ? 100 : 0;
    board.unmake();
    const noise = random() * NOISE[strength];
    return { action: moveUci(move), score: capture + queens + mates + noise };
  });
  if (scored.length === 0) return null;
  const best = Math.max(...scored.map((candidate) => candidate.score));
  const finalists = scored
    .filter((candidate) => candidate.score === best)
    .map((candidate) => candidate.action)
    .sort();
  return present(finalists[0], 'the best scored move');
}

export function chooseChessAction(
  position: string,
  random: Random,
  strength: keyof typeof NOISE = 'medium'
): string | null {
  return isChess960(position)
    ? chooseChess960Action(position, random, strength)
    : (chooseChessMove(position, random, strength)?.lan ?? null);
}
