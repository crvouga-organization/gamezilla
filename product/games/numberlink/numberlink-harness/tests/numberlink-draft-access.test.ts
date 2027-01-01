import { expect, test } from 'bun:test';
import { numberlinkGameClient } from '@product/numberlink-client/numberlink-game-client';

test('a Numberlink board without a pair remains editable and a damaged drawing opens recovery', () => {
  const authoring = numberlinkGameClient.puzzlePacks.authoring;
  const empty = JSON.stringify({
    format: 1,
    width: 3,
    height: 3,
    coverage: 'all',
    pairs: [],
  });
  expect(authoring?.editable?.(authoring.initialDefinition())).toBe(true);
  expect(authoring?.editable?.(empty)).toBe(true);
  expect(authoring?.readable?.(empty)).toBe(false);
  expect(authoring?.editable?.('not a drawing')).toBe(false);
  expect(authoring?.editable?.(JSON.stringify({ format: 1, pairs: [] }))).toBe(
    false
  );
});
