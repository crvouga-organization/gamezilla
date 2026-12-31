import { present } from '@platform/assert-shared/present';
import { squareFromIndex } from './geometry';
import { pieceEq } from './position';
import type { Move, Piece, PieceType, Position } from './types';

type CellChange = { i: number; prev: Piece | null; next: Piece | null };

function collectChanges(prev: Position, next: Position): CellChange[] {
  const out: CellChange[] = [];
  for (let i = 0; i < 64; i++) {
    const pi = prev[i] ?? null;
    const ni = next[i] ?? null;
    if (!pieceEq(pi, ni)) out.push({ i, prev: pi, next: ni });
  }
  return out;
}

export function inferLastMoveFromPositionDiff(
  prev: Position,
  next: Position
): Move | null {
  const ch = collectChanges(prev, next);
  const n = ch.length;
  if (n === 0 || n > 4) return null;

  const castle = inferCastle(prev, next, ch);
  if (castle !== null) return castle;
  if (n === 2) return inferTwoSquareChange(ch);
  return n === 3 ? inferEnPassantChange(ch) : null;
}

function captureFromDestination(
  toPrev: Piece | null,
  moverColor: Piece['color']
): PieceType | undefined {
  if (toPrev !== null && toPrev.color !== moverColor && toPrev.type !== 'k') {
    return toPrev.type;
  }
  return undefined;
}

function promotionFromPawnLand(
  mover: Piece,
  landed: Piece
): Exclude<PieceType, 'p' | 'k'> | null {
  if (mover.type !== 'p' || landed.type === 'p') return null;
  if (landed.type === 'k') return null;
  return landed.type;
}

function inferTwoSquareChange(ch: CellChange[]): Move | null {
  const fromCh = ch.find((c) => c.prev !== null && c.next === null);
  const toCh = ch.find((c) => c.next !== null);
  if (!fromCh || !toCh || fromCh.i === toCh.i) return null;

  const mover = present(fromCh.prev, 'fromCh.prev');
  const landed = present(toCh.next, 'toCh.next');
  if (mover.color !== landed.color) return null;

  const from = squareFromIndex(fromCh.i);
  const to = squareFromIndex(toCh.i);
  const captured = captureFromDestination(toCh.prev, mover.color);
  const promotion = promotionFromPawnLand(mover, landed) ?? undefined;

  return {
    from,
    to,
    ...(captured ? { captured } : {}),
    ...(promotion ? { promotion } : {}),
  };
}

function isDiagonalAdjacentPawnCapture(
  fromCand: CellChange,
  toCh: CellChange
): boolean {
  const fromFile = fromCand.i % 8;
  const toFile = toCh.i % 8;
  const fromRank = Math.floor(fromCand.i / 8);
  const toRank = Math.floor(toCh.i / 8);
  return Math.abs(fromFile - toFile) === 1 && Math.abs(fromRank - toRank) === 1;
}

type EpTriple = { fromCand: CellChange; toCh: CellChange; victim: CellChange };

function epEmptiesAndLanding(ch: CellChange[]): {
  empties: CellChange[];
  toCh: CellChange;
} | null {
  const empties = ch.filter((c) => c.prev !== null && c.next === null);
  const fills = ch.filter((c) => c.next !== null && c.prev === null);
  if (empties.length !== 2 || fills.length !== 1) return null;
  const toCh = fills[0];
  if (!toCh) return null;
  return { empties, toCh };
}

function epPawnFromAndVictim(
  empties: CellChange[],
  moverColor: Piece['color']
): { fromCand: CellChange; victim: CellChange } | null {
  const fromCand = empties.find((e) => {
    const p = e.prev;
    return p !== null && p.color === moverColor && p.type === 'p';
  });
  if (!fromCand) return null;
  const victim = empties.find((e) => e !== fromCand);
  const vp = victim?.prev;
  if (!victim || !vp || vp.type !== 'p' || vp.color === moverColor) return null;
  return { fromCand, victim };
}

function tryParseEpTriple(ch: CellChange[]): EpTriple | null {
  const head = epEmptiesAndLanding(ch);
  if (!head) return null;
  const { empties, toCh } = head;
  const mover = toCh.next;
  if (!mover || mover.type !== 'p') return null;
  const pair = epPawnFromAndVictim(empties, mover.color);
  if (!pair) return null;
  return { fromCand: pair.fromCand, toCh, victim: pair.victim };
}

function inferEnPassantChange(ch: CellChange[]): Move | null {
  const t = tryParseEpTriple(ch);
  if (!t) return null;
  const { fromCand, toCh, victim } = t;
  if (!isDiagonalAdjacentPawnCapture(fromCand, toCh)) return null;

  const epIdx = Math.floor(fromCand.i / 8) * 8 + (toCh.i % 8);
  if (victim.i !== epIdx) return null;

  return {
    from: squareFromIndex(fromCand.i),
    to: squareFromIndex(toCh.i),
    captured: 'p' as const,
    enPassant: true as const,
  };
}

function backRank(changes: readonly CellChange[]): 0 | 7 | null {
  const ranks = new Set(changes.map((change) => Math.floor(change.i / 8)));
  if (ranks.size !== 1) return null;
  return ranks.has(0) ? 0 : ranks.has(7) ? 7 : null;
}

function holds(piece: Piece | null | undefined, type: PieceType, home: Piece) {
  return piece?.type === type && piece.color === home.color;
}

const WINGS = [
  { side: 1, king: 6, rook: 5 },
  { side: -1, king: 2, rook: 3 },
] as const;

type Row = readonly (Piece | null)[];
type Wing = (typeof WINGS)[number];

function castledRow(before: Row, king: number, rook: number, wing: Wing): Row {
  return before.map((piece, file) => {
    if (file === wing.king) return before[king] ?? null;
    if (file === wing.rook) return before[rook] ?? null;
    return file === king || file === rook ? null : piece;
  });
}

function castleBetween(before: Row, after: Row, home: Piece) {
  const king = before.findIndex((piece) => holds(piece, 'k', home));
  if (king < 0) return null;
  for (const wing of WINGS)
    for (const [rook, piece] of before.entries()) {
      if (Math.sign(rook - king) !== wing.side || !holds(piece, 'r', home))
        continue;
      const castled = castledRow(before, king, rook, wing);
      if (castled.every((held, file) => pieceEq(held, after[file] ?? null)))
        return { king, rook, wing };
    }
  return null;
}

function inferCastle(
  prev: Position,
  next: Position,
  changes: readonly CellChange[]
): Move | null {
  const rank = backRank(changes);
  if (rank === null) return null;
  const row = (position: Position): Row =>
    position.slice(rank * 8, rank * 8 + 8);
  const found = castleBetween(row(prev), row(next), {
    type: 'k',
    color: rank === 0 ? 'w' : 'b',
  });
  if (found === null) return null;
  const square = (file: number) => squareFromIndex(rank * 8 + file);
  return {
    from: square(found.king),
    to: square(found.wing.king),
    castle: {
      rookFrom: square(found.rook),
      rookTo: square(found.wing.rook),
    },
  };
}
