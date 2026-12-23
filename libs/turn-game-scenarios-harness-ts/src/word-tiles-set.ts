import { present } from '@pkgs/assert-root-shared-ts/present';
import { columnOf, numbersBelow, rowOf } from './counting';

const QUARTERS: Readonly<Record<string, readonly string[]>> = {
  r1: [
    'l...T..l',
    '...l..d.',
    '....t...',
    '.l.d....',
    'T.t...l.',
    '.......t',
    '.d..l.l.',
    'l....t.d',
  ],
  mini: ['T...l.', '..t...', '.td..l', '....l.', 'l..lt.', '..l..d'],
  modern: [
    '..T...t.',
    '....l...',
    'T.d...l.',
    '.....T..',
    '.l..t..l',
    '...T..d.',
    't.l..dl.',
    '....l..d',
  ],
  super: [
    'T....l....T',
    '...d...t...',
    '..l...T..l.',
    '.d...t..d..',
    '....d..l..t',
    'l..t..l....',
    '..T..lT..l.',
    '.t..l...t..',
    '...d...t..l',
    '..l...l..d.',
    'T...t...l.d',
  ],
};
const TILE_COUNTS =
  'A9 B2 C2 D4 E12 F2 G3 H2 I9 J1 K1 L4 M2 N6 O8 P2 Q1 R6 S4 T6 U4 V2 W2 X1 Y2 Z1 ?2';
const VALUES: readonly (readonly [string, number])[] = [
  ['AEILNORSTU', 1],
  ['DG', 2],
  ['BCMP', 3],
  ['FHVWY', 4],
  ['K', 5],
  ['JX', 8],
  ['QZ', 10],
];
const COLUMNS = 'abcdefghijklmnopqrstu';

const TILES: readonly string[] = TILE_COUNTS.split(' ').flatMap((kind) =>
  numbersBelow(Number(kind.slice(1))).map(() => kind.charAt(0))
);

export const TILE_IDS: readonly number[] = TILES.map((_, id) => id);

export function letterOn(tile: number): string {
  return TILES[tile] ?? '';
}

export function valueOf(letter: string): number {
  return VALUES.find(([letters]) => letters.includes(letter))?.[1] ?? 0;
}

export function worthOf(tiles: readonly number[]): number {
  return tiles.reduce((sum, tile) => sum + valueOf(letterOn(tile)), 0);
}

export function lettersOn(tiles: readonly number[]): string {
  return tiles.map(letterOn).sort().join('');
}

export function sizeOf(layout: string): number {
  return present(QUARTERS[layout], 'a known board').length * 2 - 1;
}

export function squareAt(layout: string, cell: number): string {
  const size = sizeOf(layout);
  const fold = (at: number): number => Math.min(at, size - 1 - at);
  return (
    QUARTERS[layout]?.[fold(rowOf(cell, size))]?.charAt(
      fold(columnOf(cell, size))
    ) ?? '.'
  );
}

export function nameOf(cell: number, size: number): string {
  return `${COLUMNS.charAt(columnOf(cell, size))}${String(rowOf(cell, size) + 1)}`;
}

export function cellNamed(name: string, size: number): number | null {
  const column = COLUMNS.indexOf(name.charAt(0));
  const row = Number(name.slice(1)) - 1;
  const inside =
    column >= 0 &&
    column < size &&
    Number.isInteger(row) &&
    row >= 0 &&
    row < size;
  return inside ? row * size + column : null;
}
