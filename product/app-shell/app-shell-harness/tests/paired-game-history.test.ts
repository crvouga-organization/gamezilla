import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { openAddress } from '@product/app-shell-harness/app-lifecycle';
import { multiplayerBoardShown } from '@product/game-matchmaking-harness/multiplayer-board';
import {
  multiplayerView,
  storedMultiplayerSnapshot,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { seekGameOpponentInLocalSpace } from '@product/game-matchmaking-harness/opponent-seeking';
import { returnToGame } from '@product/game-matchmaking-harness/return-to-game';
import { openGameChoice } from '@product/game-session-harness/game-navigation';
import {
  isInSpaceOnlyItsDeviceKnows,
  shownSpaceLink,
} from '@product/spaces-harness/take-space-link';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { openHarness } from './open-app-harness';

test.each(['through','drop','expiry'])('check the connection lifetime %s', async (mode) => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(seekGameOpponentInLocalSpace, 'alice', 'connect-four', '5+0');
  const waiting = await s.until(
    async (world) => (await multiplayerView(world, 'alice')).search,
    { maxMs: 15_000, pred: (row) => row?.standing === 'waiting' }
  );
  const searchId = present(waiting, 'Alice’s accepted search').search_id;

  // Back cancels the search. A link can change games while it is still live.
  const space = present(await s.read(shownSpaceLink, 'alice'), 'Alice’s space');
  await s.apply(openAddress, 'alice', `${space}?game=chess`);
  await s.apply(openGameChoice, 'alice', 'history');
  const ui = await s.read(actorUi, 'alice');
  const history = ui.get('game-history-statistics');
  const go = ui.get('return-to-game-go');
  await history.expect.visible();
  expect(await s.read(isInSpaceOnlyItsDeviceKnows, 'alice')).toBe(true);
  expect(await go.isVisible()).toBe(false);

  const client = await s.read(({harness})=>harness.spawnClient('alice'));
  const release = present(client.env.serverDemand, 'demand').holdLiveSocket('multiplayer');
  if(mode==='expiry'){
    await s.advanceTime(35_000);
    console.log('expired', (await s.read(multiplayerView, 'alice')).search?.standing, await go.isVisible());
    release();
    return;
  }
  await s.apply(seekGameOpponentInLocalSpace, 'bob', 'connect-four', '5+0');
  const { games } = await s.until(storedMultiplayerSnapshot, {
    maxMs: 15_000,
    pred: (snapshot) => snapshot.games.length === 1,
  });
  const match = present(games[0], 'the match on the server');
  expect(match).toMatchObject({
    outcome: 'ongoing',
    time_control: 'connect-four/5+0',
  });
  await go.expect.visible({ timeoutMs: 4_000 });
  expect(await history.isVisible()).toBe(true);
  expect((await s.read(multiplayerView, 'alice')).search).toMatchObject({
    search_id: searchId,
    standing: 'matched',
    match_id: match.id,
  });

  if(mode==='drop') release();
  await s.advanceTime(35_000);
  const server = await s.read(storedMultiplayerSnapshot);
  const local = await s.read(multiplayerView,'alice');
  console.log(mode,server.games[0]?.outcome,local.game?.outcome,await go.isVisible(),await history.isVisible());
  if(mode==='through') release();
},120_000);
