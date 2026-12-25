import { expect, test } from 'bun:test';
import { prepareNamedFriend } from '@product/friends-harness/setup-friend-request';
import { searchUsername } from '@product/search-harness/search-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { USER_SEARCH_DEBOUNCE_MS } from '@product/user-search-shared/user-search-types';
import { openHarness } from './open-friends-harness';

const typeSpaceAfterName = scenarioAction({
  name: 'peopleSearchTrailingSpace.typeSpace',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.searchInput).input(' ');
    await s.session.waitForIdle();
    for (let step = 0; step < 6; step += 1) {
      await s.session.advanceTime(USER_SEARCH_DEBOUNCE_MS);
      await s.session.waitForIdle();
    }
  },
});

const searchScreen = scenarioAction({
  name: 'peopleSearchTrailingSpace.read',
  act: async (s, actorId: string, into: Record<string, boolean>) => {
    const ui = await actorUi(s, actorId);
    into['searching'] = await ui.get(Handles.searchLoading).isVisible();
    into['found'] = await ui.get(Handles.searchResultRow).isVisible();
  },
});

// regression: people-search-trailing-space-searches-forever
test('a space typed after the name leaves the person found, not searched for again', async () => {
  await using s = await openHarness();
  await prepareNamedFriend(s, 'alice');
  await prepareNamedFriend(s, 'bob');
  await s.apply(searchUsername, 'alice', 'bob');

  await s.apply(typeSpaceAfterName, 'alice');

  const screen: Record<string, boolean> = {};
  await s.apply(searchScreen, 'alice', screen);
  expect(screen).toEqual({ searching: false, found: true });
});
