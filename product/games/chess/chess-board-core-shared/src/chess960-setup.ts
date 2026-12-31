import { line960 } from '@product/chess-rules-shared/chess960';
import {
  chess960Fen,
  chess960Start,
  parseChess960,
  withStart,
} from '@product/chess-rules-shared/chess960-position';
import { validateFen } from 'chess.js';
import { fileOf, isSquare, rankOf, squareOf } from './geometry';
import type { Move, Square } from './types';

export type Chess960Castle = {
  readonly uci: string;
  readonly king: Square;
  readonly rook: Square;
  readonly kingTo: Square;
  readonly rookTo: Square;
  readonly san: string;
};

/** What a Chess960 position holds that chess.js cannot: its start, castling rights and castles. */
export type Chess960Setup = {
  readonly start: number;
  readonly rights: string;
  readonly castles: readonly Chess960Castle[];
};

function castleOf(uci: string, san: string): Chess960Castle[] {
  const king = uci.slice(0, 2);
  const rook = uci.slice(2, 4);
  if (!isSquare(king) || !isSquare(rook)) return [];
  const rank = rankOf(king);
  const long = san.startsWith('O-O-O');
  return [
    {
      uci,
      king,
      rook,
      kingTo: squareOf(long ? 'c' : 'g', rank),
      rookTo: squareOf(long ? 'd' : 'f', rank),
      san,
    },
  ];
}

export function chess960Setup(position: string): Chess960Setup | null {
  const start = chess960Start(position);
  if (start === null) return null;
  const line = line960(chess960Fen(position), []);
  return {
    start,
    rights: position.split(' ')[2] ?? '-',
    castles: line?.castles.flatMap(({ uci, san }) => castleOf(uci, san)) ?? [],
  };
}

export function validPosition(position: string): boolean {
  return chess960Start(position) === null
    ? validateFen(position).ok
    : parseChess960(position) !== null;
}

/** A chess.js position with the rights and start chess.js dropped put back. */
export function positionWith(setup: Chess960Setup | null, fen: string): string {
  if (setup === null) return fen;
  const fields = fen.split(' ');
  fields[2] = setup.rights;
  return withStart(fields.join(' '), setup.start);
}

/** The position after an action, or null when the rules refuse it. */
export function chess960After(position: string, uci: string): string | null {
  const start = chess960Start(position);
  const line = line960(chess960Fen(position), [uci]);
  return start === null || line === null ? null : withStart(line.fen, start);
}

function filesApart(a: Square, b: Square): number {
  return Math.abs(a.charCodeAt(0) - b.charCodeAt(0));
}

/**
 * The castle a king gesture means. The king onto its own rook always castles, as
 * the rules write the move. A king sent to where castling ends means it too when
 * that is too far for a king's step.
 */
export function castleMeant(
  setup: Chess960Setup | null,
  from: Square,
  to: Square
): Chess960Castle | undefined {
  return setup?.castles.find(
    (castle) =>
      castle.king === from &&
      (castle.rook === to || (castle.kingTo === to && filesApart(from, to) > 1))
  );
}

/** The squares that castle a king standing on `from`. */
export function castleTargets(
  setup: Chess960Setup | null,
  from: Square
): readonly Square[] {
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
  return files
    .map((file) => squareOf(file, rankOf(from)))
    .filter((to) => castleMeant(setup, from, to) !== undefined);
}

export function castleMove(castle: Chess960Castle): Move {
  return {
    from: castle.king,
    to: castle.kingTo,
    san: castle.san,
    castle: { rookFrom: castle.rook, rookTo: castle.rookTo },
  };
}

/** Where a waiting player may line up castling: onto a rook that has not lost its right. */
export function castlePremoves(
  setup: Chess960Setup,
  king: Square,
  white: boolean
): readonly Square[] {
  if (rankOf(king) !== (white ? '1' : '8')) return [];
  return [...setup.rights].flatMap((right) => {
    if ((right === right.toUpperCase()) !== white) return [];
    const rook = `${right.toLowerCase()}${rankOf(king)}`;
    if (!isSquare(rook)) return [];
    const end = squareOf(fileOf(rook) > fileOf(king) ? 'g' : 'c', rankOf(king));
    return filesApart(king, end) > 1 ? [rook, end] : [rook];
  });
}

/** The action a board move is sent as. Chess960 castles name the rook's square. */
export function chess960Action(position: string, move: Move): string | null {
  return chess960Start(position) === null || move.castle === undefined
    ? null
    : move.from + move.castle.rookFrom;
}

/**
 * The squares to mark for a played action. A Chess960 castle names the square its
 * rook left, so when nothing stands there the king's own end is marked instead.
 */
export function playedSquares(
  position: string,
  from: Square,
  to: Square
): { from: Square; to: Square } {
  if (chess960Start(position) === null || rankOf(from) !== rankOf(to))
    return { from, to };
  const rows = position.split(/[ /]/);
  const row = rows[8 - Number(rankOf(to))] ?? '';
  const squares = row.replace(/\d/g, (gap) => '.'.repeat(Number(gap)));
  if (squares.charAt(to.charCodeAt(0) - 97) !== '.') return { from, to };
  return {
    from,
    to: squareOf(fileOf(to) > fileOf(from) ? 'g' : 'c', rankOf(from)),
  };
}
