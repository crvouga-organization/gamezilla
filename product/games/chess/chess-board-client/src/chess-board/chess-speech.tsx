import { useLingui } from '@platform/lingui-solid-client/macro';
import type { ChessGameSnapshot } from '@product/chess-board-core-shared/game';
import {
  indexFromSquare,
  squareFromIndex,
} from '@product/chess-board-core-shared/geometry';
import type {
  Move,
  PieceColor,
  PieceType,
  Position,
  Square,
} from '@product/chess-board-core-shared/types';
import { createMemo } from 'solid-js';

function usePieceName() {
  const { t } = useLingui();
  const pieceNames = createMemo(() => ({
    p: t`pawn`,
    n: t`knight`,
    b: t`bishop`,
    r: t`rook`,
    q: t`queen`,
    k: t`king`,
  }));
  return (kind: PieceType) => pieceNames()[kind];
}

export function useChessSpeech() {
  const { t } = useLingui();
  const color = (side: PieceColor) => (side === 'w' ? t`White` : t`Black`);
  const piece = usePieceName();
  function square(at: Square, position: Position) {
    const occupant = position[indexFromSquare(at)];
    if (!occupant) return t`${at}, empty`;
    const side = color(occupant.color);
    const name = piece(occupant.type);
    return t`${at}, ${side} ${name}`;
  }
  function position(game: ChessGameSnapshot, line?: string) {
    const names = game.position.flatMap((occupant, index) => {
      const at = squareFromIndex(index);
      return occupant && (!line || at.includes(line))
        ? [square(at, game.position)]
        : [];
    });
    if (line) return names.length ? names.join('. ') : t`Empty line.`;
    const side = color(game.turn);
    const turn = game.isGameOver
      ? t`Game over.`
      : game.inCheck
        ? t`${side} in check.`
        : t`${side} to move.`;
    return [turn, names.join('. ')].join(' ');
  }
  function move(game: ChessGameSnapshot, played: Move) {
    const { from, to, promotion, captured, castle } = played;
    const landed = game.position[indexFromSquare(to)];
    if (!landed) return t`${from} to ${to}.`;
    const side = color(landed.color);
    if (castle)
      return to.startsWith('g')
        ? t`${side} castles kingside.`
        : t`${side} castles queenside.`;
    const name = piece(promotion ? 'p' : landed.type);
    if (played.enPassant)
      return t`${side} pawn ${from} takes ${to} en passant.`;
    const taken = captured && piece(captured);
    const action = taken
      ? t`${side} ${name} ${from} takes ${taken} on ${to}.`
      : t`${side} ${name} ${from} to ${to}.`;
    if (!promotion) return action;
    const promoted = piece(promotion);
    return t`${action} Promotes to ${promoted}.`;
  }
  function outcome(game: ChessGameSnapshot) {
    if (game.isCheckmate) {
      const winner = color(game.turn === 'w' ? 'b' : 'w');
      return t`Checkmate. ${winner} wins.`;
    }
    if (game.isStalemate) return t`Stalemate. Draw.`;
    if (game.isDraw) return t`Draw.`;
    return game.inCheck ? t`Check.` : '';
  }
  return { square, position, move, outcome };
}
