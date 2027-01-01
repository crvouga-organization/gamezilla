import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { formatAction } from '@product/word-tiles-shared/word-tiles-action';
import { cellName } from '@product/word-tiles-shared/word-tiles-board';
import type { GeneratedMove } from '@product/word-tiles-shared/word-tiles-moves';
import { evaluatePlacement } from '@product/word-tiles-shared/word-tiles-placement';
import type { WordTilesPosition } from '@product/word-tiles-shared/word-tiles-position';
import { pointsText } from './word-tiles-counts';

export function wordTilesSuggestion(
  position: WordTilesPosition,
  { placed }: GeneratedMove
) {
  const scored = evaluatePlacement(position.board, placed, position.ruleset);
  if (!scored.ok) return null;
  const { words, total } = scored.score;
  const main = present(words[0], 'a scoring play forms a word');
  const size = Math.sqrt(position.board.length);
  const start = cellName(
    present(main.cells[0], 'first letter of the word'),
    size
  );
  const word = main.word;
  const line =
    main.direction === 'across'
      ? t`${word} across from ${start}`
      : t`${word} down from ${start}`;
  const label = words.map((entry) => entry.word).join(' + ');
  const points = pointsText(total);
  const crossing =
    words.length > 1 ? t`${label} score ${points} together.` : null;
  const play = crossing
    ? t`Play ${line}. ${crossing}`
    : t`Play ${line} for ${points}.`;
  const blanks = placed
    .filter((tile) => tile.blank)
    .map(({ cell, letter }) => {
      const square = cellName(cell, size);
      return t`Use a blank as ${letter} on ${square}.`;
    });
  return {
    action: formatAction(
      { kind: 'place', placed, end: null },
      position.ruleset
    ),
    label,
    line,
    crossing,
    points,
    blanks,
    message: [play, ...blanks].join(' '),
  };
}
