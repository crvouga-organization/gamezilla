import { t } from '@lingui/core/macro';
import type { PuzzlePacksFrame } from '@product/game-puzzle-client/puzzle-packs-client';
import { cellName, sizeFor } from '@product/word-tiles-shared/word-tiles-board';
import { DEFAULT_LEXICON_KEY } from '@product/word-tiles-shared/word-tiles-lexicon';
import { evaluatePlacement } from '@product/word-tiles-shared/word-tiles-placement';
import { EMPTY_BOARD } from '@product/word-tiles-shared/word-tiles-position';
import {
  encodePuzzle,
  placementOf,
  puzzleProgress,
  readPuzzle,
  type WordTilesPuzzle,
  wordTilesPuzzlePacks,
} from '@product/word-tiles-shared/word-tiles-puzzle';
import { replayRelay } from '@product/word-tiles-shared/word-tiles-relay';
import { RULESET } from '@product/word-tiles-shared/word-tiles-ruleset';
import { scoreLine } from './word-tiles-preview';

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

function hintedPlacement(
  puzzle: WordTilesPuzzle,
  action: string,
  after: string
) {
  if (puzzle.nextRacks) {
    const replay = replayRelay(puzzle, after);
    return replay.valid ? replay.value.moves.at(-1) : null;
  }
  const placed = placementOf(puzzle, action);
  if (!placed) return null;
  const result = evaluatePlacement(puzzle.board, placed, puzzle.ruleset);
  return result.ok ? { placed, score: result.score } : null;
}

export const explainWordTilesHint: NonNullable<
  PuzzlePacksFrame['explainHint']
> = ({ definition, before, action, after }) => {
  if (!action.startsWith('play:')) return null;
  const result = wordTilesPuzzlePacks.rules.apply(definition, before, action);
  if (!result.accepted || result.state !== after) return null;
  const read = readPuzzle(definition);
  if (!read.valid) return null;
  const move = hintedPlacement(read.value, action, after);
  const word = move?.score.words[0];
  const start = word?.cells[0];
  if (!move || !word || start === undefined) return null;
  const size = sizeFor(read.value.ruleset);
  const from = cellName(start, size);
  const points = scoreLine(move.score);
  const line =
    word.direction === 'across'
      ? t`Across from ${from} · ${points}.`
      : t`Down from ${from} · ${points}.`;
  const blanks = move.placed
    .filter((tile) => tile.blank)
    .map(({ letter, cell }) => {
      const square = cellName(cell, size);
      return t`Blank as ${letter} on ${square}.`;
    });
  return [line, ...blanks].join(' ');
};
