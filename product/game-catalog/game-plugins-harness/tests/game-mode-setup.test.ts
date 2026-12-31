import { expect, test } from 'bun:test';
import { pairGameOpponents } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { multiplayerView } from '@product/game-matchmaking-harness/multiplayer-reads';
import { requestGameOpponent } from '@product/game-matchmaking-harness/multiplayer-search-ui';
import { seekGameOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import {
  goBackInGame,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import {
  closeSpaceScreen,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { returnToRetainedSpace } from '@product/spaces-harness/space-retained-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openConformanceHarness } from './conformance-world';

const tap = scenarioAction({
  name: 'tapGameSetupChoice',
  act: async (s, handle: string, actor: string = 'alice') =>
    (await actorUi(s, actor)).get(handle).tap(),
});

const startSearch = scenarioAction({
  name: 'startSearchFromSetup',
  act: async (s, actor: string, stakes: 'casual' | 'rated') => {
    const ui = await actorUi(s, actor);
    const find = ui.get('multiplayer-find');
    await find.wait('enabled');
    await ui.get(`multiplayer-stakes-${stakes}`).tap();
    await find.tap();
  },
});

async function openGameMenu(game: string) {
  const s = await openConformanceHarness();
  try {
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(startSpace, 'alice');
    await s.apply(pickGame, 'alice', game);
    return s;
  } catch (error) {
    await s[Symbol.asyncDispose]();
    throw error;
  }
}

const modes = [
  { game: 'quoridor', mode: 'quoridor', seats: 2 },
  { game: 'quoridor', mode: 'quoridor-four', seats: 4 },
  { game: 'quoridor', mode: 'quoridor-hill', seats: 4 },
  { game: 'connect-four', mode: 'connect-four', seats: 2 },
];

// regression: game-mode-on-main-menu
test.each(modes)(
  '$mode opens a human table with the selected number of seats',
  async ({ game, mode, seats }) => {
    await using s = await openGameMenu(game);
    const ui = await s.read((world) => actorUi(world, 'alice'));
    await ui.get(Handles.gameModes).expect.hidden();
    await ui.get(Handles.gameChoice('vs-human')).expect.visible();
    await s.apply(openGameChoice, 'alice', 'vs-human');
    if (game !== mode) {
      await s.apply(tap, Handles.gameModes);
      await s.apply(tap, Handles.gameMode(mode));
    }
    expect(await ui.get(Handles.gameModes).isVisible()).toBe(
      game === 'quoridor'
    );
    await s.apply(tap, 'game-session-create');
    await ui.get('game-session-black-choices').expect.visible();
    expect(await ui.get('game-session-blue-choices').isVisible()).toBe(
      seats === 4
    );
    await s.apply(tap, 'game-session-black-choices');
    await ui.get('game-session-black-holder').tap();
    await ui.get('game-session-black-open').expect.visible();
    expect(await ui.get('game-session-black-bot').isVisible()).toBe(false);
    const current = await s.read(
      async (world) => (await gameSessionView(world, 'alice')).current
    );
    expect(current?.sides).toHaveLength(seats);
    expect(current?.black.kind).toBe('open');
  },
  120_000
);

test.each(modes)(
  '$mode finds players for the selected mode',
  async ({ game, mode }) => {
    await using s = await openGameMenu(game);
    const ui = await s.read((world) => actorUi(world, 'alice'));
    await ui.get(Handles.gameChoice('multiplayer')).expect.visible();
    await s.apply(openGameChoice, 'alice', 'multiplayer');
    await ui.get('multiplayer-find').expect.visible();
    if (game !== mode) {
      await s.apply(tap, Handles.gameModes);
      await s.apply(tap, Handles.gameMode(mode));
    }
    expect(await ui.get(Handles.gameModes).isVisible()).toBe(
      game === 'quoridor'
    );
    await s.apply(requestGameOpponent, 'alice', '5+0');
    const found = await s.read((world) => multiplayerView(world, 'alice'));
    expect(found.search?.time_control).toBe(`${mode}/5+0`);
  },
  120_000
);

test('Back from play returns to setup after confirmation', async () => {
  await using s = await openGameMenu('chess');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(tap, Handles.gameChoice('vs-bot'));
  await s.apply(tap, 'game-session-start');
  await ui.get('game-session-board').expect.visible();
  const link = await s.read(readSpaceLink, 'alice');
  if (!link) throw new Error('Expected an open space');
  await s.apply(closeSpaceScreen, 'alice');
  await s.apply(returnToRetainedSpace, 'alice', link);
  await ui.get('game-session-board').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await s.apply(tap, 'game-back-stay');
  await ui.get('game-session-board').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await s.apply(tap, 'game-back-confirm');
  await ui.get('game-session-start').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test('puzzle packs open the library first', async () => {
  await using s = await openGameMenu('word-tiles');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(tap, Handles.gameChoice('puzzle-library'));
  await ui.get('content-play-packs').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test.each(['pong', 'light-cycles'])(
  '%s starts two players on one device from the menu',
  async (game) => {
    await using s = await openGameMenu(game);
    const ui = await s.read((world) => actorUi(world, 'alice'));
    await s.apply(tap, Handles.gameChoice('vs-human'));
    await s.apply(tap, 'friend-device-local');
    await s.apply(tap, 'game-session-create');
    await ui.get('game-session-board').expect.visible();
    const current = await s.read(
      async (world) => (await gameSessionView(world, 'alice')).current
    );
    expect(current?.status).toBe('active');
    expect(current?.black.kind).toBe('local');
  },
  120_000
);

test('Light Cycles searches in the selected four-rider queue', async () => {
  await using s = await openGameMenu('light-cycles');
  await s.apply(openGameChoice, 'alice', 'multiplayer');
  await s.apply(tap, Handles.gameMode('light-cycles-4'));
  await s.apply(startSearch, 'alice', 'casual');
  const found = await s.read(multiplayerView, 'alice');
  expect(found.search?.time_control).toStartWith('light-cycles-4/');
  expect(found.search?.stakes).toBe('casual');
}, 120_000);

test('Pong starts a rated search from setup without choosing a clock', async () => {
  await using s = await openGameMenu('pong');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(tap, Handles.gameChoice('multiplayer'));
  await s.apply(startSearch, 'alice', 'rated');
  await ui.get('multiplayer-waiting').expect.visible();
  const found = await s.read((world) => multiplayerView(world, 'alice'));
  expect(found.search?.time_control).toStartWith('pong/');
  expect(found.search?.stakes).toBe('rated');
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(startSpace, 'bob');
  await s.apply(pickGame, 'bob', 'pong');
  await s.apply(tap, Handles.gameChoice('multiplayer'), 'bob');
  await s.apply(startSearch, 'bob', 'rated');
  const other = await s.read((world) => actorUi(world, 'bob'));
  await other.get(Handles.multiplayerBoard).expect.visible();
  await ui.get(Handles.multiplayerBoard).expect.visible();
  const gameId = await ui.get('multiplayer-game').attribute('data-game-id');
  expect(gameId).toBeTruthy();
  expect(await other.get('multiplayer-game').attribute('data-game-id')).toBe(
    gameId
  );
  await s.apply(goBackInGame, 'alice');
  await s.apply(tap, 'game-back-stay');
  await ui.get(Handles.multiplayerBoard).expect.visible();
  await s.apply(goBackInGame, 'alice');
  await s.apply(tap, 'game-back-confirm');
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test.each(['vs-human', 'vs-bot'])(
  '%s settings leave the table unopened',
  async (mode) => {
    await using s = await openGameMenu('connect-four');
    const ui = await s.read((world) => actorUi(world, 'alice'));
    await s.apply(tap, Handles.gameChoice(mode));
    await ui
      .get(mode === 'vs-bot' ? 'game-session-start' : 'game-session-create')
      .expect.visible();
    const current = await s.read(
      async (world) => (await gameSessionView(world, 'alice')).current
    );
    expect(current).toBeNull();
  },
  120_000
);

test('Chess offers custom increments and 5+3 directly in the clock picker', async () => {
  await using s = await openGameMenu('chess');
  const ui = await s.read(actorUi, 'alice');
  await s.apply(tap, Handles.gameChoice('multiplayer'));
  await ui.get('multiplayer-clock-select').tap();
  await ui.get('multiplayer-time-control-5-3').expect.visible();
  await ui.get('chess-increment').expect.visible();
  await ui.get('multiplayer-time-control-5-0').tap();
  await s.apply(requestGameOpponent, 'alice', '5+3');
  expect((await s.read(multiplayerView, 'alice')).search?.time_control).toBe(
    '5+3'
  );
}, 120_000);

test('Back stops the search and returns to the menu with match settings saved', async () => {
  await using s = await openGameMenu('chess');
  const ui = await s.read(actorUi, 'alice');
  await s.apply(tap, Handles.gameChoice('multiplayer'));
  await ui.get('multiplayer-clock-select').tap();
  await ui.get('multiplayer-time-control-5-3').tap();
  await s.apply(startSearch, 'alice', 'rated');
  await ui.get('multiplayer-waiting').expect.visible();
  await ui.get('multiplayer-stop').expect.hidden();
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
  await s.apply(tap, Handles.gameChoice('multiplayer'));
  await ui.get('multiplayer-find').expect.visible();
  expect(await ui.get('multiplayer-clock-select').attribute('data-value')).toBe(
    '5+3'
  );
  expect(await ui.get('multiplayer-stakes').attribute('data-value')).toBe(
    'rated'
  );
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoice('multiplayer')).expect.visible();
}, 120_000);

test('matched Chess returns to setup after a draw offer and restore', async () => {
  await using s = await openGameMenu('chess');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(tap, Handles.gameChoice('multiplayer'));
  await s.apply(requestGameOpponent, 'alice', '5+0');
  await ui.get('multiplayer-waiting').expect.visible();
  await s.apply(seekGameOpponent, 'bob', 'chess', '5+0');
  await s.apply(pairGameOpponents);
  await ui.get('multiplayer-game').expect.visible();
  const before = await s.read(multiplayerView, 'alice');
  expect(before.game?.outcome).toBe('ongoing');
  await s.apply(tap, 'multiplayer-offer-draw');
  await s.apply(goBackInGame, 'alice');
  await s.apply(tap, 'game-back-stay');
  const link = await s.read(readSpaceLink, 'alice');
  if (!link) throw new Error('Expected an open space');
  await s.apply(closeSpaceScreen, 'alice');
  await s.apply(returnToRetainedSpace, 'alice', link);
  await ui.get('multiplayer-game').expect.visible();
  const restored = await s.read(multiplayerView, 'alice');
  expect(restored.game?.id).toBe(before.game?.id);
  expect(restored.game?.outcome).toBe('ongoing');
  await s.apply(goBackInGame, 'alice');
  await s.apply(tap, 'game-back-confirm');
  await ui.get('multiplayer-find').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);
