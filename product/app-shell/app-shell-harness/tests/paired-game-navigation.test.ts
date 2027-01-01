import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { multiplayerBoardShown } from '@product/game-matchmaking-harness/multiplayer-board';
import {
  givenOpponentSearch,
  pairGameOpponents,
} from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  multiplayerView,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { returnToGame } from '@product/game-matchmaking-harness/return-to-game';
import {
  openSpacesTab,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness } from './open-app-harness';

const tap = scenarioAction({
  name: 'tapOnlineGame',
  act: async (world, id: string) =>
    (await actorUi(world, 'alice')).get(id).tap(),
});

async function host(s: OpenHarness, actor: string) {
  await s.apply(signInWithGoogle, actor);
  await s.apply(startSpace, actor);
  present(await s.read(readSpaceLink, actor), 'a shared space');
}

async function online(s: OpenHarness) {
  await s.apply(openSpacesTab, 'alice');
  await s.apply(tap, Handles.spacesGamesTab);
  await s.apply(tap, 'browse-mode-online');
}

async function waiting(s: OpenHarness, control: string) {
  const row = await s.until(
    async (world) => (await multiplayerView(world, 'alice')).search,
    {
      maxMs: 15_000,
      pred: (search) =>
        search?.standing === 'waiting' && search.time_control === control,
    }
  );
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-waiting').expect.visible();
  return present(row, 'an accepted search').search_id;
}

async function preserveSearch(s: OpenHarness) {
  await online(s);
  await s.apply(tap, 'browse-game-connect-four');
  const first = await waiting(s, 'connect-four/5+0');
  await online(s);
  await s.apply(tap, 'browse-game-chess');
  expect(await waiting(s, 'connect-four/5+0')).toBe(first);
  return first;
}

async function pair(s: OpenHarness, searchId: string, control: string) {
  await s.apply(givenOpponentSearch, 'bob', control);
  await s.apply(pairGameOpponents, 'alice', true);
  const { game, search } = await s.until(
    (world) => multiplayerView(world, 'alice'),
    {
      maxMs: 4_000,
      pred: (view) => view.search?.standing === 'matched' && view.game !== null,
    }
  );
  const match = present(game, 'a paired game');
  expect(match).toMatchObject({ outcome: 'ongoing', time_control: control });
  expect(search).toMatchObject({
    search_id: searchId,
    standing: 'matched',
    match_id: match.id,
  });
  expect(await s.read(waitingSearchCount)).toBe(0);
  return match.id;
}

async function expectOpeningTurn(s: OpenHarness, matchId: string) {
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-game').expect.visible({ timeoutMs: 4_000 });
  const board = await s.read(multiplayerBoardShown, 'alice');
  expect(board).toMatchObject({ gameId: matchId, outcome: 'ongoing', canMove: true });
  await ui.get('return-to-game').expect.hidden();
}

test.each(['guest', 'signed-in player'])(
  'a %s sees the board from the preserved search when another game was selected',
  async (player) => {
    await using s = await openHarness({ mode: 'fast', seed: 1 });
    if (player === 'signed-in player') await host(s, 'alice');
    await host(s, 'bob');
    const search = await preserveSearch(s);
    await expectOpeningTurn(s, await pair(s, search, 'connect-four/5+0'));
  },
  120_000
);

test('a competing search can pair while the new Find is still in flight', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await host(s, 'alice');
  await host(s, 'bob');
  await online(s);
  const net = await s.read((world) => world.harness.net);
  const request = net.holdHttp('alice', '/api/mutations');
  let matchId: string;
  try {
    await s.apply(tap, 'browse-game-connect-four');
    await s.until(() => request.requestsStarted() > 0, { maxMs: 15_000 });
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-waiting').expect.visible();
    await s.apply(givenOpponentSearch, 'alice', '3+2');
    matchId = await pair(s, await waiting(s, '3+2'), '3+2');
  } finally {
    net.releaseHttp('alice', '/api/mutations');
  }
  await expectOpeningTurn(s, matchId);
}, 120_000);

test('pairing leaves personal history open until the player chooses Return', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await host(s, 'alice');
  await host(s, 'bob');
  const search = await preserveSearch(s);
  await s.apply(openSpacesTab, 'alice');
  await s.apply(tap, Handles.tabProfile);
  await s.apply(tap, 'profile-tabs-matches');
  await s.apply(tap, 'open-personal-history');
  const matchId = await pair(s, search, 'connect-four/5+0');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('return-to-game-go').expect.visible();
  await ui.get('personal-search').expect.visible();
  await s.apply(returnToGame, 'alice');
  await expectOpeningTurn(s, matchId);
}, 120_000);
