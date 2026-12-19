import {
  bonusSquareAt,
  cellName,
  letterMultiplier,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import type { ScoredWord } from '@libs/word-tiles-shared-ts/word-tiles-placement';
import { letterPoints } from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { squareName } from './word-tiles-cells';

export function wordDetail(before: string, after: string, word: ScoredWord) {
  const notes: string[] = [];
  const values = word.cells.map((cell) => {
    const tile = present(after[cell], 'played letter');
    const blank = tile !== tile.toUpperCase();
    const square = before[cell] === '.' ? bonusSquareAt(cell) : null;
    const name = cellName(cell);
    if (blank) notes.push(t`${name} blank scores 0`);
    if (square) notes.push(`${name} ${squareName(square)}`);
    const factor = letterMultiplier(square);
    const value = blank ? 0 : letterPoints(tile);
    return factor > 1 ? `${value} × ${factor}` : String(value);
  });
  const sum = values.join(' + ');
  const math = word.multiplier > 1 ? `(${sum}) × ${word.multiplier}` : sum;
  const direction = word.direction === 'across' ? t`across` : t`down`;
  return [
    `${word.word} ${direction}`,
    `${math} = ${word.points}`,
    ...notes,
  ].join(' · ');
}
