import { expect, test } from 'bun:test';
import { setupFriendsPair } from '@product/friends-harness/setup-friends-pair';
import { renameSpace, startSpace } from '@product/spaces-harness/space-actions';
import { spaceNameShown } from '@product/spaces-harness/spaces-ui-reads';
import { focusActor } from '@product/test-world-harness/shell-actions';
import { openHarness } from './open-friends-harness';

test('a host clears the space name and the space is named after them again', async () => {
  // regression: space-rename-clear-name
  await using s = await openHarness();
  await setupFriendsPair(s, 'alice', 'bob');
  await s.apply(focusActor, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(renameSpace, 'alice', 'Friday puzzles');
  await s.until((h) => spaceNameShown(h, 'alice'), {
    pred: (shown) => shown === 'Friday puzzles',
  });
  await s.apply(renameSpace, 'alice', '');
  const shown = await s.until((h) => spaceNameShown(h, 'alice'), {
    pred: (title) => title !== null && title !== 'Friday puzzles',
  });
  expect(shown?.endsWith('’s space')).toBe(true);
}, 60_000);
