import {
  type FenFields,
  fenConsistencyError,
  serializeFen,
} from '@pkgs/chess-rules-shared-ts/fen';
import { isSquare } from '@pkgs/chess-rules-shared-ts/squares';
import { canonicalPosition } from './study-pgn';

export type Setup = {
  readonly placement: string;
  readonly turn: 'w' | 'b';
  readonly castling: string;
  readonly ep: string;
  readonly halfmove: number;
  readonly fullmove: number;
};

export function setupFromFen(fen: string): Setup {
  const [placement = '', turn, castling = '-', ep = '-', halfmove, fullmove] =
    fen.trim().split(/\s+/);
  return {
    placement,
    turn: turn === 'b' ? 'b' : 'w',
    castling,
    ep,
    halfmove: Number(halfmove),
    fullmove: Number(fullmove),
  };
}

function fields(setup: Setup): FenFields {
  return {
    placement: setup.placement,
    sideToMove: setup.turn,
    castling: setup.castling,
    enPassant: setup.ep,
    halfmoveClock: setup.halfmove,
    fullmoveNumber: setup.fullmove,
  };
}

export function setupFen(setup: Setup): string {
  return serializeFen(fields(setup));
}

export function availableRights(setup: Setup): string {
  const position = fields(setup);
  return [...'KQkq']
    .filter(
      (castling) =>
        !fenConsistencyError({ ...position, castling, enPassant: '-' })
    )
    .join('');
}

export function availableEnPassant(setup: Setup): readonly string[] {
  const position = fields(setup);
  const rank = setup.turn === 'w' ? '6' : '3';
  return [...'abcdefgh']
    .map((file) => file + rank)
    .filter(
      (enPassant) =>
        !fenConsistencyError({ ...position, castling: '-', enPassant })
    );
}

function retainedRights(setup: Setup) {
  return (
    [...availableRights(setup)]
      .filter((right) => setup.castling.includes(right))
      .join('') || '-'
  );
}

export function placePiece(setup: Setup, square: string, piece: string): Setup {
  if (!isSquare(square) || !/^[KQRBNPkqrbnp]?$/.test(piece)) return setup;
  const board = setup.placement.replace(/[1-8]/g, (n) => '.'.repeat(Number(n)));
  const ranks = (
    piece === 'K' || piece === 'k' ? board.replaceAll(piece, '.') : board
  ).split('/');
  const row = 8 - Number(square[1]);
  const file = square.charCodeAt(0) - 'a'.charCodeAt(0);
  const rank = ranks[row];
  if (!rank) return setup;
  ranks[row] = rank.slice(0, file) + (piece || '.') + rank.slice(file + 1);
  const placement = ranks
    .join('/')
    .replace(/\.+/g, (gap) => String(gap.length));
  if (placement === setup.placement) return setup;
  const next = { ...setup, placement, ep: '-', halfmove: 0 };
  return { ...next, castling: retainedRights(next) };
}

export function setupProblem(
  setup: Setup
): 'kings' | 'pawn' | 'rights' | 'en-passant' | 'position' | null {
  const { placement, castling, ep, halfmove } = setup;
  if (placement.split('K').length !== 2 || placement.split('k').length !== 2)
    return 'kings';
  if (/^[^/]*[pP]|[pP][^/]*$/.test(placement)) return 'pawn';
  if (castling !== retainedRights(setup)) return 'rights';
  if (ep !== '-' && (halfmove !== 0 || !availableEnPassant(setup).includes(ep)))
    return 'en-passant';
  return canonicalPosition(setupFen(setup)) ? null : 'position';
}
