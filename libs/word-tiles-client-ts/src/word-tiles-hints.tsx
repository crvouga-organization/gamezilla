import {
  formatAction,
  parseAction,
} from '@libs/word-tiles-shared-ts/word-tiles-action';
import {
  bonusSquareAt,
  cellAt,
  cellColumn,
  cellName,
  cellRow,
  neighbours,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import {
  bestExchangePlan,
  rankMovesByEquity,
} from '@libs/word-tiles-shared-ts/word-tiles-equity';
import { parseHand } from '@libs/word-tiles-shared-ts/word-tiles-hidden';
import {
  type Lexicon,
  loadedLexicon,
  loadLexicon,
} from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import {
  type GeneratedMove,
  type SlicedMoveSearch,
  searchMoves,
} from '@libs/word-tiles-shared-ts/word-tiles-moves';
import {
  boardIsEmpty,
  evaluatePlacement,
  isOccupied,
  unknownWords,
} from '@libs/word-tiles-shared-ts/word-tiles-placement';
import {
  decodePosition,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import { BLANK, tileSymbol } from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type {
  CompanionSuggestion,
  HintRequest,
  HintSearch,
} from '@pkgs/turn-game-shared-ts/game-companion';
import { type HintStep, hintArea } from '@pkgs/turn-game-shared-ts/hint-area';

const HINT_BUDGET = 120_000;

export function rackCell(tile: number): string {
  return `rack-${tile}`;
}

function letters(tiles: readonly number[]): string {
  return tiles
    .map((tile) => (tileSymbol(tile) === BLANK ? t`blank` : tileSymbol(tile)))
    .sort()
    .join(', ');
}

function areaCells(size: number, placed: readonly number[]): readonly string[] {
  return hintArea({
    around: placed.map((cell) => ({
      column: cellColumn(cell, size),
      row: cellRow(cell, size),
    })),
    columns: size,
    rows: size,
    open: () => true,
  }).map(({ row, column }) =>
    cellName(present(cellAt(row, column, size), 'a hinted square'), size)
  );
}

function areaIdea(position: WordTilesPosition, move: GeneratedMove): string {
  if (boardIsEmpty(position.board))
    return t`Your first word has to cross the center.`;
  const size = Math.sqrt(position.board.length);
  const bonus = move.placed.some((tile) => {
    const square = bonusSquareAt(tile.cell, size, position.ruleset);
    return square === 'DW' || square === 'TW';
  });
  return bonus
    ? t`A word bonus is in reach.`
    : t`There is a good place for a word.`;
}

function areaStep(position: WordTilesPosition, move: GeneratedMove): HintStep {
  const cells = areaCells(
    Math.sqrt(position.board.length),
    move.placed.map((tile) => tile.cell)
  );
  const from = present(cells[0], 'first hinted square');
  const to = present(cells.at(-1), 'last hinted square');
  return {
    message: `${areaIdea(position, move)} ${t`Look in the marked area, ${from} to ${to}.`}`,
    cells,
  };
}

function joined(board: string, move: GeneratedMove): readonly string[] {
  const size = Math.sqrt(board.length);
  if (boardIsEmpty(board))
    return [cellName(Math.floor(board.length / 2), size)];
  const touching = move.placed.flatMap((tile) =>
    neighbours(tile.cell, size).filter((cell) => isOccupied(board, cell))
  );
  return [...new Set(touching)].map((cell) => cellName(cell, size));
}

function tilesStep(board: string, move: GeneratedMove): HintStep {
  const tiles = move.tiles.map((tile) => tile.tile);
  const used = letters(tiles);
  return {
    message: boardIsEmpty(board)
      ? t`Use these tiles: ${used}. Which word do they make?`
      : t`Use these tiles: ${used}. Join them to the marked squares.`,
    cells: [...joined(board, move), ...tiles.map(rackCell)],
  };
}

function wordsOf(position: WordTilesPosition, move: GeneratedMove): string {
  const scored = evaluatePlacement(
    position.board,
    move.placed,
    position.ruleset
  );
  return scored.ok ? scored.score.words.map((w) => w.word).join(' + ') : '';
}

function playHint(
  position: WordTilesPosition,
  move: GeneratedMove
): CompanionSuggestion {
  const size = Math.sqrt(position.board.length);
  const cells = move.placed.map((tile) => cellName(tile.cell, size));
  const words = wordsOf(position, move);
  const start = present(cells[0], 'first square of the word');
  const points = move.score;
  return {
    action: formatAction(
      { kind: 'place', placed: move.placed, end: null },
      position.ruleset
    ),
    label: words,
    steps: [
      areaStep(position, move),
      tilesStep(position.board, move),
      { message: t`Play ${words} from ${start} for ${points} points.`, cells },
    ],
  };
}

function withoutAWord(
  position: WordTilesPosition,
  rack: readonly number[]
): CompanionSuggestion {
  const plan = bestExchangePlan(rack, position.bag);
  if (plan === null)
    return {
      action: formatAction({ kind: 'pass', end: null }, position.ruleset),
      label: t`Pass`,
      steps: [
        {
          message: t`I can't find a word for these tiles, and the bag is too low to exchange. Pass this turn.`,
          cells: rack.map(rackCell),
        },
      ],
    };
  const swapped = letters(plan.discard);
  return {
    action: formatAction(
      { kind: 'exchange', count: plan.discard.length, end: null },
      position.ruleset
    ),
    label: t`Exchange ${swapped}`,
    steps: [
      {
        message: t`I can't find a word for these tiles. Exchange some of them.`,
        cells: rack.map(rackCell),
      },
      {
        message: t`Exchange ${swapped} and keep the rest.`,
        cells: plan.discard.map(rackCell),
      },
    ],
  };
}

function answerHint(
  position: WordTilesPosition,
  pending: string,
  lexicon: Lexicon
): CompanionSuggestion | null {
  const action = parseAction(pending);
  if (action?.kind !== 'place') return null;
  const scored = evaluatePlacement(
    position.board,
    action.placed,
    position.ruleset
  );
  if (!scored.ok) return null;
  const size = Math.sqrt(position.board.length);
  const cells = action.placed.map((tile) => cellName(tile.cell, size));
  const unknown = unknownWords(scored.score, lexicon.has).join(', ');
  return {
    action: unknown === '' ? 'accept' : 'challenge',
    label: unknown === '' ? t`Accept play` : t`Challenge words`,
    steps: [
      { message: t`Read every new word the marked tiles make.`, cells },
      {
        message:
          unknown === ''
            ? t`Every new word is in the word list. Accept the play.`
            : t`Not in the word list: ${unknown}. Challenge the play.`,
        cells,
      },
    ],
  };
}

function useWordList(key: string) {
  let failed = false;
  if (loadedLexicon(key) === null)
    loadLexicon(key).catch(() => {
      failed = true;
    });
  return { lexicon: () => loadedLexicon(key), failed: () => failed };
}

const NOTHING: HintSearch = { think: () => true, found: () => null };

export function searchWordTilesHint({
  position: text,
  privateHand,
}: HintRequest): HintSearch {
  const position = decodePosition(text);
  const rack = privateHand === null ? null : parseHand(privateHand);
  if (position?.ended !== null || rack === null) return NOTHING;
  const words = useWordList(position.lexicon);
  let search: SlicedMoveSearch | null = null;
  const think = (): boolean => {
    const lexicon = words.lexicon();
    if (lexicon === null) return words.failed();
    if (position.pending !== undefined) return true;
    search ??= searchMoves({
      board: position.board,
      ruleset: position.ruleset,
      rack,
      trie: lexicon.trie,
      budget: HINT_BUDGET,
    });
    return search.think();
  };
  const found = (): CompanionSuggestion | null => {
    const lexicon = words.lexicon();
    if (lexicon === null) return null;
    if (position.pending !== undefined)
      return answerHint(position, position.pending, lexicon);
    const moves = search?.result().moves ?? [];
    const best = rankMovesByEquity(moves, rack, position.bag)[0];
    return best === undefined
      ? withoutAWord(position, rack)
      : playHint(position, best.move);
  };
  return { think, found };
}
