import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { openAddress } from '@product/app-shell-harness/app-lifecycle';
import {
  joinMultiplayerSpace,
  multiplayerBoardShown,
} from '@product/game-matchmaking-harness/multiplayer-board';
import {
  givenOpponentSearch,
  pairGameOpponents,
} from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  multiplayerView,
  storedMultiplayerSnapshot,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { seekGameOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import { returnToGame } from '@product/game-matchmaking-harness/return-to-game';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import {
  openSpacesTab,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import {
  refreshActorQueries,
  restartApp,
} from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  MUTATIONS,
  observePhone,
  pairWithBob,
} from './online-search-admission-helpers';
import { openHarness } from './open-app-harness';
import { cancel } from './quick-match-helpers';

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

async function acceptedSearch(s: OpenHarness, control: string) {
  const row = await s.until(
    async (world) => (await multiplayerView(world, 'alice')).search,
    {
      maxMs: 15_000,
      pred: (search) =>
        search?.standing === 'waiting' && search.time_control === control,
    }
  );
  return present(row, 'an accepted search').search_id;
}

async function preserveSearch(s: OpenHarness) {
  await online(s);
  await s.apply(tap, 'browse-game-connect-four');
  const first = await acceptedSearch(s, 'connect-four/5+0');
  await online(s);
  await s.apply(tap, 'browse-game-chess');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-waiting').expect.visible();
  expect(await acceptedSearch(s, 'connect-four/5+0')).toBe(first);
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
  expect(board).toMatchObject({
    gameId: matchId,
    outcome: 'ongoing',
    canMove: true,
  });
}

test.each(['guest', 'signed-in player', 'shared space host'])(
  'a %s sees the board from the preserved search when another game was selected',
  async (player) => {
    await using s = await openHarness({ mode: 'fast', seed: 1 });
    if (player === 'signed-in player') await s.apply(signInWithGoogle, 'alice');
    if (player === 'shared space host') await host(s, 'alice');
    await host(s, 'bob');
    const search = await preserveSearch(s);
    await expectOpeningTurn(s, await pair(s, search, 'connect-four/5+0'));
    const ui = await s.read(actorUi, 'alice');
    await ui.get('return-to-game').expect.hidden();
  },
  120_000
);

async function expectPairedBoard(s: OpenHarness, gameId: string) {
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-game').expect.visible({ timeoutMs: 4_000 });
  expect(await s.read(multiplayerBoardShown, 'alice')).toMatchObject({
    gameId,
    outcome: 'ongoing',
  });
  await ui.get('return-to-game').expect.hidden();
  await ui.get('multiplayer-waiting').expect.hidden();
}

test('a Connect Four pairing that beats Cancel while Chess is selected opens the board and survives refresh', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await host(s, 'bob');
  const searchId = await preserveSearch(s);
  const net = await s.read((world) => world.harness.net);
  using phone = await observePhone(s);
  const stop = net.holdHttp('alice', MUTATIONS, { admitted: true });
  const ui = await s.read(actorUi, 'alice');
  try {
    await s.apply(tap, 'multiplayer-cancel-search');
    await s.until(() => stop.requestsStarted() === 1, { maxMs: 4_000 });
    await ui.get('multiplayer-stopping').expect.visible();
    expect(await pairWithBob(s)).toHaveLength(1);
  } finally {
    net.releaseHttp('alice', MUTATIONS);
  }
  await s.until(() => phone.stops.length > 0, { maxMs: 4_000 });
  expect(phone.stops).toMatchObject([{ searchId }]);
  const { games } = await s.read(storedMultiplayerSnapshot);
  const match = present(games[0], 'the paired Connect Four game');
  expect(match).toMatchObject({
    time_control: 'connect-four/5+0',
    outcome: 'ongoing',
  });
  await expectPairedBoard(s, match.id);
  await s.apply(refreshActorQueries, 'alice');
  await expectPairedBoard(s, match.id);
  await s.apply(restartApp, 'alice');
  await expectPairedBoard(s, match.id);
  expect((await s.read(multiplayerView, 'alice')).search).toMatchObject({
    search_id: searchId,
    standing: 'matched',
    match_id: match.match_id,
  });
  expect(await s.read(waitingSearchCount)).toBe(0);
  expect((await s.read(storedMultiplayerSnapshot)).games).toMatchObject([
    { id: match.id, outcome: 'ongoing' },
  ]);
}, 120_000);

test('Cancel on the preserved search stays at game choices when it wins', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await host(s, 'bob');
  const searchId = await preserveSearch(s);
  await cancel(s, searchId);
  expect(await pairWithBob(s)).toHaveLength(0);
  await s.apply(refreshActorQueries, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
  await ui.get('multiplayer-game').expect.hidden();
  await ui.get('return-to-game').expect.hidden();
}, 120_000);

test.each(['waiting', 'matched'])(
  'a competing search first seen as %s opens its board after a refused Find',
  async (firstSeen) => {
    await using s = await openHarness({ mode: 'fast', seed: 1 });
    await host(s, 'alice');
    await host(s, 'bob');
    await online(s);
    const net = await s.read((world) => world.harness.net);
    const request = net.holdHttp('alice', '/api/mutations');
    try {
      await s.apply(tap, 'browse-game-connect-four');
      await s.until(() => request.requestsStarted() > 0, { maxMs: 15_000 });
      const ui = await s.read(actorUi, 'alice');
      await ui.get('multiplayer-waiting').expect.visible();
      if (firstSeen === 'matched') net.holdHttp('alice', '/api/query');
      await s.apply(givenOpponentSearch, 'alice', '3+2');
      if (firstSeen === 'waiting') await acceptedSearch(s, '3+2');
      await s.apply(givenOpponentSearch, 'bob', '3+2');
      await s.apply(pairGameOpponents, 'alice', true);
      if (firstSeen === 'matched')
        expect((await s.read(multiplayerView, 'alice')).search).toBeNull();
    } finally {
      net.releaseHttp('alice', '/api/mutations');
      if (firstSeen === 'matched') net.releaseHttp('alice', '/api/query');
    }
    const { games } = await s.read(storedMultiplayerSnapshot);
    expect(games).toHaveLength(1);
    const game = present(games[0], 'the competing match');
    expect(game.time_control).toBe('3+2');
    await expectOpeningTurn(s, game.id);
    const ui = await s.read(actorUi, 'alice');
    await ui.get('return-to-game-go').expect.visible();
    await s.apply(returnToGame, 'alice');
    await ui.get('return-to-game').expect.hidden();
    await expectOpeningTurn(s, game.id);
    expect(await s.read(waitingSearchCount)).toBe(0);
  },
  120_000
);

test('pairing leaves another game’s history open until the player chooses Return', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await host(s, 'alice');
  await host(s, 'bob');
  await s.apply(pickGame, 'alice', 'chess');
  await s.apply(openGameChoice, 'alice', 'history');
  const ui = await s.read(actorUi, 'alice');
  const history = ui.get('game-history-statistics');
  await history.expect.visible();
  await s.apply(givenOpponentSearch, 'alice', 'connect-four/5+0');
  const search = await acceptedSearch(s, 'connect-four/5+0');
  const matchId = await pair(s, search, 'connect-four/5+0');
  await ui.get('return-to-game-go').expect.visible();
  await history.expect.visible();
  await s.apply(returnToGame, 'alice');
  await expectOpeningTurn(s, matchId);
}, 120_000);

test('Return from history in a personal space opens the match delivered by a later sync', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(signInWithGoogle, 'alice');
  await host(s, 'bob');
  await online(s);
  await s.apply(tap, 'browse-game-connect-four');
  const searchId = await acceptedSearch(s, 'connect-four/5+0');
  const path = await s.read((w) =>
    present(w.actors.get('alice'), 'alice').currentPath()
  );
  const chess = new URLSearchParams({ game: 'chess' });
  await s.apply(
    openAddress,
    'alice',
    `${path.split('?')[0]}?${chess.toString()}`
  );
  await s.apply(openGameChoice, 'alice', 'history');
  const ui = await s.read(actorUi, 'alice');
  const history = ui.get('game-history-statistics');
  await history.expect.visible();
  await s.apply(givenOpponentSearch, 'bob', 'connect-four/5+0');
  await s.apply(pairGameOpponents, 'alice', true);
  await s.apply(refreshActorQueries, 'alice');
  const { game, search } = await s.read(multiplayerView, 'alice');
  const matchId = present(game, 'the synced match').id;
  expect(search).toMatchObject({ search_id: searchId, match_id: matchId });
  await ui.get('return-to-game-go').expect.visible();
  await history.expect.visible();
  await s.apply(returnToGame, 'alice');
  await expectOpeningTurn(s, matchId);
}, 120_000);

test('spectating a friend keeps their board open until the player chooses Return', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await host(s, 'alice');
  await host(s, 'bob');
  const ownId = await pair(s, await preserveSearch(s), 'connect-four/5+0');
  await expectOpeningTurn(s, ownId);
  await s.apply(openSpacesTab, 'alice');
  await host(s, 'dan');
  await s.apply(seekGameOpponent, 'carol', 'chess', '3+2');
  await s.apply(givenOpponentSearch, 'dan', '3+2');
  await s.apply(pairGameOpponents, 'carol', true);
  const watched = present(
    (await s.read(multiplayerView, 'carol')).game,
    'the friend’s game'
  );
  await s.apply(joinMultiplayerSpace, 'alice', 'carol');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('return-to-game-go').expect.visible();
  expect(await s.read(multiplayerBoardShown, 'alice')).toMatchObject({
    gameId: watched.id,
    canMove: false,
  });
  await s.apply(returnToGame, 'alice');
  await expectOpeningTurn(s, ownId);
}, 120_000);
