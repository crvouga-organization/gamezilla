import '@product/test-world-harness/preload';

import { expect, spyOn, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { openAddress } from '@product/app-shell-harness/app-lifecycle';
import { multiplayerBoardShown } from '@product/game-matchmaking-harness/multiplayer-board';
import { givenOpponentSearch } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  multiplayerView,
  storedMultiplayerSnapshot,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { requestGameOpponent } from '@product/game-matchmaking-harness/multiplayer-search-ui';
import { seekGameOpponentInLocalSpace } from '@product/game-matchmaking-harness/opponent-seeking';
import { returnToGame } from '@product/game-matchmaking-harness/return-to-game';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import {
  isInSpaceOnlyItsDeviceKnows,
  shownSpaceLink,
} from '@product/spaces-harness/take-space-link';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { playerIdentityOf } from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness } from './open-app-harness';

async function aliceDemand(s: OpenHarness) {
  const { env } = await s.read(({ harness }) => harness.spawnClient('alice'));
  return present(env.serverDemand, 'Alice’s connection demand');
}

async function readHistory(s: OpenHarness) {
  await s.apply(openGameChoice, 'alice', 'history');
  const ui = await s.read(actorUi, 'alice');
  const history = ui.get('game-history-statistics');
  const go = ui.get('return-to-game-go');
  await history.expect.visible();
  expect(await go.isVisible()).toBe(false);
  return { ui, history, go };
}

async function acceptedSearch(s: OpenHarness) {
  const waiting = await s.until(
    async (world) => (await multiplayerView(world, 'alice')).search,
    { maxMs: 15_000, pred: (row) => row?.standing === 'waiting' }
  );
  return present(waiting, 'Alice’s accepted search').search_id;
}

async function startSignedInPersonalSpace(s: OpenHarness) {
  await prefetchDeferred();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const demand = await aliceDemand(s);
  expect(demand.needsLiveSocket()).toBe(true);
  await s.advanceTime(3_000);
  expect(demand.needsLiveSocket()).toBe(false);
}

async function searchThenRead(
  s: OpenHarness,
  { guest = false, clock = '5+0' } = {}
) {
  if (guest) await s.apply(startSpace, 'alice');
  else await startSignedInPersonalSpace(s);
  await s.apply(pickGame, 'alice', 'connect-four');
  await s.apply(openGameChoice, 'alice', 'multiplayer');
  await s.apply(requestGameOpponent, 'alice', clock);
  expect((await s.read(playerIdentityOf, 'alice'))?.isAnon).toBe(guest);
  const searchId = await acceptedSearch(s);

  const space = present(await s.read(shownSpaceLink, 'alice'), 'Alice’s space');
  const chess = new URLSearchParams({ game: 'chess' });
  await s.apply(openAddress, 'alice', `${space}?${chess.toString()}`);
  const view = await readHistory(s);
  if (!guest)
    expect(await s.read(isInSpaceOnlyItsDeviceKnows, 'alice')).toBe(true);
  return { ...view, searchId };
}

async function pair(s: OpenHarness, clock = '5+0') {
  await s.apply(seekGameOpponentInLocalSpace, 'bob', 'connect-four', clock);
  const { games } = await s.until(storedMultiplayerSnapshot, {
    maxMs: 15_000,
    pred: (snapshot) => snapshot.games.length === 1,
  });
  const match = present(games[0], 'the match on the server');
  expect(match).toMatchObject({
    outcome: 'ongoing',
    time_control: `connect-four/${clock}`,
  });
  return match.id;
}

test.each(['guest', 'signed-in player'])(
  'a %s gets Return without interrupting another game’s History',
  async (player) => {
    await using s = await openHarness({ mode: 'fast', seed: 1 });
    const { ui, history, go, searchId } = await searchThenRead(s, {
      guest: player === 'guest',
    });
    const matchId = await pair(s);
    await go.expect.visible({ timeoutMs: 4_000 });
    expect(await history.isVisible()).toBe(true);
    expect((await s.read(multiplayerView, 'alice')).search).toMatchObject({
      search_id: searchId,
      standing: 'matched',
      match_id: matchId,
    });

    await s.apply(returnToGame, 'alice');
    await ui.get('multiplayer-game').expect.visible({ timeoutMs: 4_000 });
    await go.expect.hidden();
    expect(await s.read(multiplayerBoardShown, 'alice')).toMatchObject({
      gameId: matchId,
      outcome: 'ongoing',
    });
  },
  120_000
);

test('a daily match offers Return without keeping a permanent connection', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  const { go } = await searchThenRead(s, { clock: '1d' });
  await pair(s, '1d');
  await go.expect.visible({ timeoutMs: 4_000 });
  expect((await aliceDemand(s)).needsLiveSocket()).toBe(false);
}, 120_000);

test('a missed opening turn removes Return and releases the connection while History stays open', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  const { history, go } = await searchThenRead(s);
  const matchId = await pair(s);
  await go.expect.visible({ timeoutMs: 4_000 });
  const demand = await aliceDemand(s);
  expect(demand.needsLiveSocket()).toBe(true);
  await s.advanceTime(35_000);
  expect((await s.read(multiplayerView, 'alice')).game).toMatchObject({
    id: matchId,
    outcome: 'aborted',
  });
  expect(await history.isVisible()).toBe(true);
  expect(await go.isVisible()).toBe(false);
  expect(demand.needsLiveSocket()).toBe(false);
}, 120_000);

test('an idle personal space keeps no live connection', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await startSignedInPersonalSpace(s);
  await s.apply(pickGame, 'alice', 'chess');
  await readHistory(s);
  expect((await aliceDemand(s)).needsLiveSocket()).toBe(false);
}, 120_000);

test('a shared space receives the match on its existing connection', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  present(await s.read(readSpaceLink, 'alice'), 'a shared space');
  await s.apply(pickGame, 'alice', 'chess');
  const { history, go } = await readHistory(s);
  const demand = await aliceDemand(s);
  expect(demand.needsLiveSocket()).toBe(true);
  const hold = spyOn(demand, 'holdLiveSocket');
  try {
    await s.apply(givenOpponentSearch, 'alice', 'connect-four/5+0');
    await acceptedSearch(s);
    await pair(s);
    await go.expect.visible({ timeoutMs: 4_000 });
    expect(await history.isVisible()).toBe(true);
    expect(hold).not.toHaveBeenCalled();
  } finally {
    hold.mockRestore();
  }
}, 120_000);

test('a search lease expiring during History releases the connection without a row change', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  const { history, go, searchId } = await searchThenRead(s);
  const demand = await aliceDemand(s);
  await s.advanceTime(25_000);
  expect(demand.needsLiveSocket()).toBe(true);
  await s.advanceTime(10_000);
  expect((await s.read(multiplayerView, 'alice')).search).toMatchObject({
    search_id: searchId,
    standing: 'waiting',
  });
  expect(demand.needsLiveSocket()).toBe(false);
  expect(await history.isVisible()).toBe(true);
  expect(await go.isVisible()).toBe(false);
}, 120_000);
