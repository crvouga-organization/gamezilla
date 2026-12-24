import { expect, test } from 'bun:test';
import { denialWithWayForward } from '@product/game-puzzle-client/catalogue-denial';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';

const BARE: DenialView = {
  subject: 'permission',
  title: 'Only the puzzle team can load puzzles',
  dataSet: { testid: 'permission-denial', reason: 'not_granted' },
};

const back = { label: 'Back to Administration', onPress: (): void => {} };

test('a denial with no next step takes the page’s body and action', () => {
  const shown = denialWithWayForward(BARE, {
    body: 'Ask an administrator for puzzle team access.',
    action: back,
  });
  expect(shown.title).toBe(BARE.title);
  expect(shown.body).toBe('Ask an administrator for puzzle team access.');
  expect(shown.action).toBe(back);
});

test('a denial that already says what unlocks it keeps its own words and action', () => {
  const own = { label: 'See plans', onPress: (): void => {} };
  const shown = denialWithWayForward(
    { ...BARE, body: 'Upgrade to load more.', action: own },
    { body: 'Ask an administrator for puzzle team access.', action: back }
  );
  expect(shown.body).toBe('Upgrade to load more.');
  expect(shown.action).toBe(own);
});
