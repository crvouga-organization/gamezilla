import { expect, test } from 'bun:test';
import { wordTilesGameClient } from '@product/word-tiles-client/word-tiles-game-client';

test('the Word Tiles editor opens a new relay and sends a damaged rack to recovery', () => {
  const authoring = wordTilesGameClient.puzzlePacks.authoring;
  expect(authoring?.editable?.(authoring.initialDefinition())).toBe(true);
  expect(authoring?.editable?.('not a puzzle')).toBe(false);
  expect(authoring?.editable?.(JSON.stringify({ rack: '123' }))).toBe(false);
});
