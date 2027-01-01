import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';

import { pairGameOpponents } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { waitingSearchCount } from '@product/game-matchmaking-harness/multiplayer-reads';
import {
  openSpacesTab,
  returnToOwnSpace,
} from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { CONNECT_FOUR, startSearch } from './online-search-lease-helpers';
import {
  cancel,
  fresh,
  online,
  searchOf,
  tap,
  waiting,
} from './quick-match-helpers';

async function minimizeSearch(s: OpenHarness) {
  const first = await startSearch(s);
  await s.apply(openSpacesTab, 'alice');
  return first;
}

async function expectNewSearch(s: OpenHarness, first: string, control: string) {
  const ui = await s.read(actorUi, 'alice');
  const row = await s.until(searchOf, {
    maxMs: 4000,
    pred: (next) => next?.standing === 'waiting' && next.search_id !== first,
  });
  expect(row).toMatchObject({ time_control: control, stakes: 'casual' });
  await ui.get('multiplayer-waiting').expect.visible();
  expect(await s.read(waitingSearchCount)).toBe(1);
  const id = present(row, 'a replacement search').search_id;
  expect(id).not.toBe(first);
  await cancel(s, id);
}

test.each(['guest', 'signed-in player'])(
  'a %s can start Chess after a minimized search expires before the pairing pass',
  async (player) => {
    await using s = await fresh();
    if (player === 'signed-in player') await s.apply(signInWithGoogle, 'alice');
    const first = await minimizeSearch(s);
    await s.advanceTime(38_000);
    await online(s);
    await s.apply(tap, 'browse-game-chess');
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-search-description').expect.text('Chess', {
      exact: false,
      timeoutMs: 4000,
    });
    await expectNewSearch(s, first, '5+0');
  },
  120_000
);

test('Chess settings are usable when the expired search still looks active locally', async () => {
  await using s = await fresh();
  const first = await minimizeSearch(s);
  await s.advanceTime(38_000);
  await online(s);
  await s.apply(tap, 'match-settings-chess');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-find').expect.visible({ timeoutMs: 4000 });
  await ui.get('multiplayer-waiting').expect.hidden();
  await s.apply(pairGameOpponents, 'alice');
  expect(await s.read(waitingSearchCount)).toBe(0);
  await s.apply(tap, 'multiplayer-find');
  await expectNewSearch(s, first, '5+0');
}, 120_000);

test('returning before expiry renews the same search beyond its original deadline', async () => {
  await using s = await fresh();
  const first = await minimizeSearch(s);
  await s.advanceTime(21_000);
  await s.apply(tap, Handles.spacesActiveTab);
  await s.apply(returnToOwnSpace, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-waiting').expect.visible({ timeoutMs: 4000 });
  await s.advanceTime(20_000);
  await s.apply(pairGameOpponents, 'alice');
  await ui.get('multiplayer-waiting').expect.visible({ timeoutMs: 4000 });
  expect(await waiting(s, CONNECT_FOUR)).toBe(first);
  await cancel(s, first);
}, 120_000);

test('returning to an expired search offers Find again for the same game', async () => {
  await using s = await fresh();
  const first = await minimizeSearch(s);
  await s.advanceTime(38_000);
  await s.apply(tap, Handles.spacesActiveTab);
  await s.apply(returnToOwnSpace, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-find').expect.visible({ timeoutMs: 4000 });
  await ui.get('multiplayer-waiting').expect.hidden();
  await s.apply(tap, 'multiplayer-find');
  await expectNewSearch(s, first, CONNECT_FOUR);
}, 120_000);
