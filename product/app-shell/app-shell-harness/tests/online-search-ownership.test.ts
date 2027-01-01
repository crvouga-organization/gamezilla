import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import {
  multiplayerView,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { openSpacesTab } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import {
  duringLaunch,
  fresh,
  searchOf,
  tap,
  waiting,
} from './quick-match-helpers';

const laptopTap = scenarioAction({
  name: 'tapLaptopMatchControl',
  act: async (world, control: string) =>
    (await actorUi(world, 'laptop')).get(control).tap(),
});

for (const exit of [Handles.navBack, 'multiplayer-cancel-search']) {
  test(`Using ${exit} on a pending phone request preserves a laptop search`, async () => {
    await using s = await fresh();
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(signInWithGoogleAsAccount, 'laptop', 'alice');
    await s.apply(openSpacesTab, 'laptop');
    for (const control of [
      Handles.spacesGamesTab,
      'browse-mode-online',
      'match-settings-chess',
      'multiplayer-clock-select',
      'multiplayer-time-control-3-2',
      'multiplayer-stakes-rated',
    ])
      await s.apply(laptopTap, control);

    const laptopSearch = await duringLaunch(s, 'find', async () => {
      await s.apply(laptopTap, 'multiplayer-find');
      const id = await waiting(s, '3+2', 'rated');
      const phone = await s.read(actorUi, 'alice');
      await phone
        .get('multiplayer-search-description')
        .expect.text('5+0 Connect Four', { exact: false });
      await s.apply(tap, exit);
      return id;
    });
    await s.advanceTime(3_000);
    const expected = {
      search_id: laptopSearch,
      time_control: '3+2',
      stakes: 'rated',
      standing: 'waiting',
    };
    expect(await s.read(searchOf)).toMatchObject(expected);
    expect((await s.read(multiplayerView, 'laptop')).search).toMatchObject(
      expected
    );
    expect(await s.read(waitingSearchCount)).toBe(1);
  }, 120_000);
}
