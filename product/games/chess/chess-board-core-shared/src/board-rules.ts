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
  /** Whether a king on `from` castles by going onto its own rook on `to`. */
  readonly castlesOnto: (from: Square, to: Square) => boolean;
  readonly moveRequiresPromotion: (from: Square, to: Square) => boolean;
  readonly tryMove: (move: MoveInput) => TryMoveResult;
};

const EMPTY: readonly Square[] = Object.freeze([]);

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

export type ControlledDests = ReadonlyMap<Square, readonly Square[]>;

export type ControlledRulesArgs = {
  readonly position: () => Position;
  readonly turn: () => PieceColor;
  readonly movableColor: () => PieceColor | 'both' | null;
  readonly dests: () => ControlledDests;
  readonly premoveDests?: () => ControlledDests;
  readonly onTryMove: (move: MoveInput) => TryMoveResult;
  readonly requiresPromotion?: (from: Square, to: Square) => boolean;
};

export function controlledRules(args: ControlledRulesArgs): BoardRulesPort {
  const colorOk = (square: Square): boolean => {
    const movable = args.movableColor();
    if (movable === null) return false;
    const piece = args.position()[indexFromSquare(square)];
    if (piece === null || piece === undefined) return false;
    return movable === 'both' || piece.color === movable;
  };
  return {
    getTurn: () => args.turn(),
    getPosition: () => args.position(),
    ownsMovable: (square) => colorOk(square),
    isPremovable(square, player, premovesEnabled) {
      if (!premovesEnabled || player === null) return false;
      if (args.turn() === player) return false;
      const piece = args.position()[indexFromSquare(square)];
      return piece !== null && piece !== undefined && piece.color === player;
    },
    legalTargetsFrom: (square) => args.dests().get(square) ?? EMPTY,
    premoveTargetsFrom: (square) =>
      (args.premoveDests ?? args.dests)().get(square) ?? EMPTY,
    castlesOnto: (from, to) =>
      colorOk(from) &&
      colorOk(to) &&
      (args.dests().get(from) ?? EMPTY).includes(to),
    moveRequiresPromotion: (from, to) =>
      args.requiresPromotion?.(from, to) ?? false,
    tryMove: (move) => args.onTryMove(move),
  };
}
