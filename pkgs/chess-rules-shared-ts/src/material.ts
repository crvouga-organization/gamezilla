import { positionPartOf } from './fen';

export type MaterialPiece = 'q' | 'r' | 'b' | 'n' | 'p';

export type MaterialSide = 'white' | 'black';

export const MATERIAL_VALUES: Readonly<Record<MaterialPiece, number>> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
};

const STARTING_COUNTS: Readonly<Record<MaterialPiece, number>> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const DISPLAY_ORDER: readonly MaterialPiece[] = ['q', 'r', 'b', 'n', 'p'];

const FEN_PIECE_ENTRY: Readonly<
  Record<string, readonly [MaterialSide, MaterialPiece]>
> = {
  Q: ['white', 'q'],
  R: ['white', 'r'],
  B: ['white', 'b'],
  N: ['white', 'n'],
  P: ['white', 'p'],
  q: ['black', 'q'],
  r: ['black', 'r'],
  b: ['black', 'b'],
  n: ['black', 'n'],
  p: ['black', 'p'],
};

const CAPTURED_FIGURINES: Readonly<
  Record<MaterialSide, Readonly<Record<MaterialPiece, string>>>
> = {
  white: { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
  black: { q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
};

export type MaterialBalance = {
  readonly whitePoints: number;
  readonly blackPoints: number;
  readonly whiteAdvantage: number;
  readonly blackAdvantage: number;
  readonly capturedByWhite: readonly MaterialPiece[];
  readonly capturedByBlack: readonly MaterialPiece[];
};

function countPieces(placement: string): {
  white: Record<MaterialPiece, number>;
  black: Record<MaterialPiece, number>;
} {
  const counts = {
    white: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    black: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };
  for (const ch of placement) {
    const entry = FEN_PIECE_ENTRY[ch];
    if (entry !== undefined) counts[entry[0]][entry[1]] += 1;
  }
  return counts;
}

function totalPoints(counts: Readonly<Record<MaterialPiece, number>>): number {
  let total = 0;
  for (const piece of DISPLAY_ORDER) {
    total += counts[piece] * MATERIAL_VALUES[piece];
  }
  return total;
}

function missingPieces(
  counts: Readonly<Record<MaterialPiece, number>>
): readonly MaterialPiece[] {
  const missing: MaterialPiece[] = [];
  for (const piece of DISPLAY_ORDER) {
    const lost = Math.max(0, STARTING_COUNTS[piece] - counts[piece]);
    for (let index = 0; index < lost; index += 1) {
      missing.push(piece);
    }
  }
  return missing;
}

export function materialBalance(position: string): MaterialBalance {
  const placement = (positionPartOf(position) ?? '').split(' ')[0] ?? '';
  const { white, black } = countPieces(placement);
  const whitePoints = totalPoints(white);
  const blackPoints = totalPoints(black);
  return {
    whitePoints,
    blackPoints,
    whiteAdvantage: Math.max(0, whitePoints - blackPoints),
    blackAdvantage: Math.max(0, blackPoints - whitePoints),
    capturedByWhite: missingPieces(black),
    capturedByBlack: missingPieces(white),
  };
}

export function capturedPiecesText(
  pieces: readonly MaterialPiece[],
  capturer: MaterialSide
): string {
  const glyphs = CAPTURED_FIGURINES[capturer];
  return pieces.map((piece) => glyphs[piece]).join('');
}

export function materialAdvantageLabel(
  balance: MaterialBalance,
  side: MaterialSide
): string | null {
  const advantage =
    side === 'white' ? balance.whiteAdvantage : balance.blackAdvantage;
  return advantage > 0 ? `+${String(advantage)}` : null;
}
