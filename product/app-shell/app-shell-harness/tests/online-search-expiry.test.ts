import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { openAddress } from '@product/app-shell-harness/app-lifecycle';
import { pairGameOpponents } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { waitingSearchCount } from '@product/game-matchmaking-harness/multiplayer-reads';
import {
  openSpacesTab,
  returnToOwnSpace,
} from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import {
  partition,
  refreshActorQueries,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  cancel,
  fresh,
  online,
  searchOf,
  tap,
  waiting,
} from './quick-match-helpers';

const CONNECT_FOUR = 'connect-four/5+0';

async function startSearch(s: OpenHarness) {
  await online(s);
  await s.apply(tap, 'browse-game-connect-four');
  return waiting(s, CONNECT_FOUR);
}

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

test('the game menu clears the wait on expiry and opening Find sends no renewal', async () => {
  await using s = await fresh();
  const first = await startSearch(s);
  const path = await s.read((world) =>
    present(world.actors.get('alice'), 'Alice’s space').currentPath()
  );
  await s.apply(openAddress, 'alice', `${path.split('?')[0]}?game=chess`);
  const ui = await s.read(actorUi, 'alice');
  const choice = Handles.gameChoice('multiplayer');
  await ui
    .get(choice)
    .expect.text('Searching for an opponent', { exact: false });
  await s.advanceTime(31_000);
  await ui.get(choice).expect.text('Find a match');
  expect(await s.read(searchOf)).toMatchObject({
    search_id: first,
    standing: 'waiting',
  });
  const net = await s.read((world) => world.harness.net);
  const requests = net.holdHttp('alice', '/api/mutations');
  try {
    await s.apply(tap, choice);
    await ui.get('multiplayer-find').expect.visible({ timeoutMs: 4000 });
    await s.advanceTime(11_000);
    expect(requests.requestsStarted()).toBe(0);
    await ui.get('multiplayer-waiting').expect.hidden();
  } finally {
    net.releaseHttp('alice', '/api/mutations');
  }
}, 120_000);

test('a delayed renewal restores the same wait when the newer lease arrives', async () => {
  await using s = await fresh();
  const first = await startSearch(s);
  const ui = await s.read(actorUi, 'alice');
  const net = await s.read((world) => world.harness.net);
  // Let the server renew, but keep the new deadline off this device.
  await s.apply(partition, 'alice:events');
  net.holdHttp('alice', '/api/query');
  const renewal = net.holdHttp('alice', '/api/mutations');
  renewal.acceptWithoutAnswer();
  try {
    await s.advanceTime(32_000);
    expect(renewal.requestsStarted()).toBeGreaterThan(0);
    await ui.get('multiplayer-find').expect.visible({ timeoutMs: 4000 });
    await ui.get('multiplayer-waiting').expect.hidden();
    await s.apply(pairGameOpponents, 'alice');
    expect(await s.read(waitingSearchCount)).toBe(1);
  } finally {
    net.releaseHttp('alice', '/api/mutations');
    net.releaseHttp('alice', '/api/query');
    await s.apply(restoreActorConnection, 'alice:events');
  }
  await s.apply(refreshActorQueries, 'alice');
  await ui.get('multiplayer-waiting').expect.visible({ timeoutMs: 4000 });
  expect(await waiting(s, CONNECT_FOUR)).toBe(first);
  await cancel(s, first);
}, 120_000);
