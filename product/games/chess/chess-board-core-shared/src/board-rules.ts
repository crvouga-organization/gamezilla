import type { ChessGame, MoveInput, TryMoveResult } from './game';
import { indexFromSquare } from './geometry';
import type { PieceColor, Position, Square } from './types';

export type BoardRulesPort = {
  readonly getTurn: () => PieceColor;
  readonly getPosition: () => Position;
  readonly ownsMovable: (square: Square) => boolean;
  readonly isPremovable: (
    square: Square,
    player: PieceColor | null,
    premovesEnabled: boolean
  ) => boolean;
  readonly legalTargetsFrom: (square: Square) => readonly Square[];
  readonly premoveTargetsFrom: (square: Square) => readonly Square[];
  readonly castlesOnto: (from: Square, to: Square) => boolean;
  readonly moveRequiresPromotion: (from: Square, to: Square) => boolean;
  readonly tryMove: (move: MoveInput) => TryMoveResult;
};

export function chessGameRules(
  game: ChessGame,
  seat?: () => PieceColor | null
): BoardRulesPort {
  const canMove = () => {
    const player = seat?.();
    return !player || player === game.getSnapshot().turn;
  };
  return {
    getTurn: () => game.getSnapshot().turn,
    getPosition: () => game.getSnapshot().position,
    ownsMovable(square) {
      const { position, turn, isGameOver } = game.getSnapshot();
      return (
        canMove() &&
        !isGameOver &&
        position[indexFromSquare(square)]?.color === turn
      );
    },
    isPremovable(square, player, premovesEnabled) {
      if (!premovesEnabled || player === null) return false;
      const { position, turn } = game.getSnapshot();
      if (game.getSnapshot().isGameOver || turn === player) return false;
      const piece = position[indexFromSquare(square)];
      return piece !== null && piece !== undefined && piece.color === player;
    },
    legalTargetsFrom: (square) => game.legalMovesFrom(square),
    premoveTargetsFrom: (square) => game.premoveTargetsFrom(square),
    castlesOnto: (from, to) => game.castlesOnto(from, to),
    moveRequiresPromotion: (from, to) => game.moveRequiresPromotion(from, to),
    tryMove: (move) => (canMove() ? game.tryMove(move) : { ok: false }),
  };
}
