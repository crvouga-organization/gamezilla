import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_PUZZLE_FEED_CONFIG,
  readPuzzleFeedConfig,
} from '@product/game-puzzle-shared/puzzle-feed-config';

describe('notation in the stored feed choices', () => {
  test("defaults to the game's own default", () => {
    expect(DEFAULT_PUZZLE_FEED_CONFIG.notation).toBe('');
  });

  test('a legacy row without the field still decodes, to the default', () => {
    expect(
      readPuzzleFeedConfig({ mode: 'auto', customRating: 1500 })?.notation
    ).toBe('');
  });

  test('a stored key round-trips verbatim', () => {
    for (const notation of ['san', 'figurine'])
      expect(
        readPuzzleFeedConfig({ ...DEFAULT_PUZZLE_FEED_CONFIG, notation })
          ?.notation
      ).toBe(notation);
  });

  test('an unusable key falls back to the default rather than voiding the row', () => {
    for (const notation of ['not a key', 7, 'x'.repeat(33)]) {
      const decoded = readPuzzleFeedConfig({
        ...DEFAULT_PUZZLE_FEED_CONFIG,
        notation,
      });
      expect(decoded).toBeDefined();
      expect(decoded?.notation).toBe('');
    }
  });
});

test('opening tags survive a stored feed without widening the notation grammar', () => {
  const key = 'tag:Caro-Kann_Defense';
  const saved = readPuzzleFeedConfig({
    ...DEFAULT_PUZZLE_FEED_CONFIG,
    themes: ['fork', key, key, 'tag:', 'tag:invalid tag'],
    notation: key,
  });
  expect(saved?.themes).toEqual(['fork', key]);
  expect(saved?.notation).toBe('');
});
