import { expect, spyOn, test } from 'bun:test';
import { wordTilesGameShared } from '@libs/word-tiles-shared-ts/word-tiles-game';
import * as lexicons from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import {
  encodePuzzle,
  readPuzzle,
} from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import { present } from '@pkgs/assert-root-shared-ts/present';

const content = present(wordTilesGameShared.puzzleContent, 'puzzle content');
const opening = present(content.starterPacks?.[0]?.puzzles[0], 'opening relay');
const rules = content.rules;
test('a new device can start Leave a hook before the word list loads but cannot score words yet', () => {
  const loading = spyOn(lexicons, 'loadedLexicon').mockReturnValue(null);
  try {
    expect(opening.title).toBe('Leave a hook');
    const definition = opening.definition;
    const state = JSON.stringify({ v: 2, plays: [] });
    expect(rules.initial(definition)).toEqual({ accepted: true, state });
    expect(rules.validateState(definition, state)).toEqual({ valid: true });
    expect(rules.complete(definition, state)).toBe(false);
    expect(content.statistics?.(definition, state)).toEqual({
      target: 21,
      score: 0,
    });
    expect(loading).not.toHaveBeenCalled();
    const first = present(opening.witness[0], 'first move');
    expect(rules.apply(definition, state, first)).toMatchObject({
      accepted: false,
      issues: [{ code: 'lexicon-unavailable' }],
    });
    const played = JSON.stringify({ v: 2, plays: opening.witness });
    expect(rules.complete(definition, played)).toBe(false);
    expect(rules.validateState(definition, played).valid).toBe(false);
    const occupied = present(
      content.starter?.puzzles.find((item) => item.id === 'make-it-longer'),
      'CAT'
    );
    expect(rules.initial(occupied.definition)).toMatchObject({
      accepted: false,
      issues: [{ code: 'lexicon-unavailable' }],
    });
  } finally {
    loading.mockRestore();
  }
});

test('empty boards still require a known lexicon and at most two blanks across all relay racks', () => {
  const read = readPuzzle(opening.definition);
  if (!read.valid) throw new Error('opening definition');
  const invalid = encodePuzzle({ ...read.value, rack: '??TDOGS' });
  expect(rules.initial(invalid)).toMatchObject({
    accepted: false,
    issues: [{ code: 'inventory' }],
  });
  const unknown = encodePuzzle({ ...read.value, lexicon: 'unlisted' });
  expect(rules.initial(unknown)).toMatchObject({
    accepted: false,
    issues: [{ code: 'lexicon-unknown' }],
  });
});
