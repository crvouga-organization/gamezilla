import { beforeAll, describe, expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { present } from '@platform/assert-shared/present';
import type { CompanionSuggestion } from '@platform/turn-game-shared/game-companion';
import { boardWith } from '@product/word-tiles-client/word-tiles-board-view.example';
import { formatAction } from '@product/word-tiles-shared/word-tiles-action';
import { CENTER_CELL } from '@product/word-tiles-shared/word-tiles-board';
import {
  DEFAULT_LEXICON_KEY,
  loadLexicon,
} from '@product/word-tiles-shared/word-tiles-lexicon';
import {
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { rackTileIds } from '@product/word-tiles-shared/word-tiles-rack-ids';
import { rackCell, searchWordTilesHint } from '../src/word-tiles-hints';

i18n.loadAndActivate({ locale: 'en', messages: {} });

const MOST_SLICES = 20_000;
const PLAYABLE = [11, 0, 80, 76, 17, 70, 53];
const STUCK = [92, 90, 91, 47, 48, 49, 29];

const OPENING = newPosition(2, DEFAULT_LEXICON_KEY);
const CHALLENGEABLE = newPosition(2, DEFAULT_LEXICON_KEY, 'r1.double');

beforeAll(async () => {
  await loadLexicon(DEFAULT_LEXICON_KEY);
});

function hintFor(
  position: WordTilesPosition,
  rack: readonly number[] | null
): CompanionSuggestion | null {
  const search = searchWordTilesHint({
    position: encodePosition(position),
    privateHand: rack === null ? null : rack.join(','),
  });
  for (let slice = 0; slice < MOST_SLICES; slice++)
    if (search.think()) return search.found();
  throw new Error('the hint never finished searching');
}

function steps(hint: CompanionSuggestion | null) {
  return present(hint, 'a hint').steps;
}

describe('a Word Tiles hint', () => {
  // regression: hint-button-that-did-nothing
  test('goes from an area to the tiles to the word and its score', () => {
    const hint = present(hintFor(OPENING, PLAYABLE), 'a hint');
    const [area, tiles, word] = hint.steps;
    expect(hint.steps).toHaveLength(3);
    for (const early of [area, tiles])
      expect(early?.message).not.toContain(hint.label);
    expect(area?.message).toContain('Look in the marked area');
    expect(area?.cells.length).toBeGreaterThan(word?.cells.length ?? 0);
    expect(tiles?.message).toContain('Use these tiles');
    expect(tiles?.cells.some((cell) => cell.startsWith('rack-'))).toBe(true);
    expect(word?.message).toContain(hint.label);
    expect(word?.message).toMatch(/for \d+ points/);
    for (const cell of word?.cells ?? []) expect(area?.cells).toContain(cell);
  });

  test('offers an exchange when no word can be made', () => {
    const [first, second] = steps(hintFor(OPENING, STUCK));
    expect(first?.message).toContain("can't find a word");
    expect(first?.cells).toEqual(STUCK.map(rackCell));
    expect(second?.message).toContain('Exchange');
    expect(second?.cells.length).toBeGreaterThan(0);
  });

  test('says to pass when nothing can be played or exchanged', () => {
    const hint = hintFor({ ...OPENING, bag: 0 }, STUCK);
    expect(hint?.action).toBe(
      formatAction({ kind: 'pass', end: null }, OPENING.ruleset)
    );
    expect(steps(hint)[0]?.message).toContain('Pass this turn');
  });

  test.each([
    ['CAT', 'accept', 'Accept the play'],
    ['XQT', 'challenge', 'XQT'],
  ])('answers a waiting %s with %s', (word, action, said) => {
    const pending = formatAction(
      {
        kind: 'place',
        placed: [...word].map((letter, index) => ({
          cell: CENTER_CELL - 1 + index,
          letter,
          blank: false,
        })),
        end: null,
      },
      CHALLENGEABLE.ruleset
    );
    const hint = hintFor({ ...CHALLENGEABLE, pending }, PLAYABLE);
    expect(hint?.action).toBe(action);
    expect(steps(hint)[0]?.message).not.toContain('Accept');
    expect(steps(hint).at(-1)?.message).toContain(said);
  });

  test('has nothing to say without the player’s own tiles', () => {
    expect(hintFor(OPENING, null)).toBeNull();
  });
});

describe('Word Tiles hints that build on existing letters', () => {
  test.each([
    ['across', 'g8', 'i8', 'j8'],
    ['down', 'h7', 'h9', 'h10'],
  ])(
    'locates the whole word %s when extending DOG',
    (direction, from, join, added) => {
      const board = boardWith([
        { from, letters: 'DOG', down: direction === 'down' },
      ]);
      const [area, tiles, answer] = steps(
        hintFor({ ...OPENING, board, bag: 0, racks: [1, 7] }, rackTileIds('S'))
      );
      expect(area?.message).not.toContain('DOGS');
      expect(answer?.message).toContain(`DOGS ${direction} from ${from}`);
      expect(tiles?.message).toContain(join);
      expect(tiles?.message).not.toContain('DOGS');
      expect(answer?.cells).toEqual([added]);
    }
  );

  test('names the blank assignment and both words of a crossing', () => {
    const board = boardWith([
      { from: 'g8', letters: 'DOG' },
      { from: 'i7', letters: 'AI' },
    ]);
    const [, tiles, answer] = steps(
      hintFor({ ...OPENING, board, bag: 0, racks: [1, 7] }, rackTileIds('?'))
    );
    expect(tiles?.message).toContain('blank');
    expect(tiles?.message).not.toContain('DOGS');
    expect(answer?.message).toContain('blank as S on j8');
    expect(answer?.message).toContain('DOGS + IS score 6 points');
    expect(answer?.cells).toEqual(['j8']);
  });
});
