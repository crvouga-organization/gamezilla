import { t } from '@lingui/core/macro';
import { DEFAULT_LEXICON_KEY } from '@product/word-tiles-shared/word-tiles-lexicon';
import { EMPTY_BOARD } from '@product/word-tiles-shared/word-tiles-position';
import {
  encodePuzzle,
  puzzleProgress,
  readPuzzle,
} from '@product/word-tiles-shared/word-tiles-puzzle';
import { RULESET } from '@product/word-tiles-shared/word-tiles-ruleset';

export function initialWordTilesPuzzle(): string {
  return encodePuzzle({
    ruleset: RULESET.id,
    lexicon: DEFAULT_LEXICON_KEY,
    board: EMPTY_BOARD,
    rack: 'AEINRST',
    target: 20,
  });
}

export function wordTilesPuzzleStatus(
  definition: string,
  state: string
): string | null {
  const read = readPuzzle(definition);
  if (!read.valid) return null;
  const target = read.value.target;
  if (read.value.nextRacks)
    return t`Score ${target} points across three racks. Your words stay on the board.`;
  const score = puzzleProgress(state).score;
  return score === null
    ? t`Score at least ${target} points in one move.`
    : t`Your last move scored ${score} of ${target}.`;
}
