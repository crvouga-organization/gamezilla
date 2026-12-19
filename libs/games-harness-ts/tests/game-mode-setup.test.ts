import { expect, test } from 'bun:test';
import { pairGameOpponents } from '@libs/game-matchmaking-harness-ts/multiplayer-fixtures';
import { multiplayerView } from '@libs/game-matchmaking-harness-ts/multiplayer-reads';
import { requestGameOpponent } from '@libs/game-matchmaking-harness-ts/multiplayer-search-ui';
import { seekGameOpponent } from '@libs/game-matchmaking-harness-ts/opponent-seeking';
import {
  goBackInGame,
  openGameChoice,
  pickGame,
} from '@libs/game-session-harness-ts/game-navigation';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { actorUi, scenarioAction } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import {
  closeSpaceScreen,
  startSpace,
} from '@libs/spaces-harness-ts/space-actions';
import { returnToRetainedSpace } from '@libs/spaces-harness-ts/space-retained-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { openConformanceHarness } from './conformance-world';

const tap = scenarioAction({
  name: 'tapGameSetupChoice',
  act: async (s, handle: string, actor: string = 'alice') =>
    (await actorUi(s, actor)).get(handle).tap(),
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
    if (game !== mode) await s.apply(tap, Handles.gameMode(mode));
    expect(await ui.get(Handles.gameModes).isVisible()).toBe(
      game === 'quoridor'
    );
    await s.apply(tap, 'game-session-create');
    await ui.get('game-session-black-choices').expect.visible();
    expect(await ui.get('game-session-blue-choices').isVisible()).toBe(
      seats === 4
    );
    await s.apply(tap, 'game-session-black-choices');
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
    if (game !== mode) await s.apply(tap, Handles.gameMode(mode));
    expect(await ui.get(Handles.gameModes).isVisible()).toBe(
      game === 'quoridor'
    );
    await s.apply(requestGameOpponent, 'alice', '5+0');
    const found = await s.read((world) => multiplayerView(world, 'alice'));
    expect(found.search?.time_control).toBe(`${mode}/5+0`);
  },
  120_000
);

test('a single press opens a table in the default mode', async () => {
  await using s = await openGameMenu('quoridor');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(tap, Handles.gameChoice('vs-human'));
  await ui.get('game-session-black-choices').expect.visible();
  await ui.get('game-session-blue-choices').expect.hidden();
}, 120_000);

test('a single press starts a rated search in the default mode', async () => {
  await using s = await openGameMenu('quoridor');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get(Handles.gameModes).expect.hidden();
  await s.apply(tap, Handles.gameChoice('multiplayer'));
  await ui.get('multiplayer-waiting').expect.visible();
  const found = await s.read((world) => multiplayerView(world, 'alice'));
  expect(found.search?.time_control).toBe('quoridor/5+0');
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test('Back from quick play stays on the board until confirmed, then returns to the menu', async () => {
  await using s = await openGameMenu('chess');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(tap, Handles.gameChoice('vs-bot'));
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
  await ui.get(Handles.gameChoices).expect.visible();
  await ui.get('game-session-start').expect.hidden();
}, 120_000);

test('Back from a pack shortcut confirms exit and skips the pack library', async () => {
  await using s = await openGameMenu('word-tiles');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(tap, Handles.gameChoice('puzzle-library'));
  await ui.get('content-attempt').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await s.apply(tap, 'game-back-stay');
  await ui.get('content-attempt').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await s.apply(tap, 'game-back-confirm');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test.each(['pong', 'light-cycles'])(
  '%s starts two players on one device from the menu',
  async (game) => {
    await using s = await openGameMenu(game);
    const ui = await s.read((world) => actorUi(world, 'alice'));
    await s.apply(tap, Handles.gameChoice('one-device'));
    await ui.get('game-session-board').expect.visible();
    const current = await s.read(
      async (world) => (await gameSessionView(world, 'alice')).current
    );
    expect(current?.status).toBe('active');
    expect(current?.black.kind).toBe('local');
  },
  120_000
);

test('Pong goes straight to a rated search without choosing a clock', async () => {
  await using s = await openGameMenu('pong');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(tap, Handles.gameChoice('multiplayer'));
  await ui.get('multiplayer-waiting').expect.visible();
  const found = await s.read((world) => multiplayerView(world, 'alice'));
  expect(found.search?.time_control).toStartWith('pong/');
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(startSpace, 'bob');
  await s.apply(pickGame, 'bob', 'pong');
  await s.apply(tap, Handles.gameChoice('multiplayer'), 'bob');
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
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test.each(['vs-human', 'vs-bot'])(
  '%s settings leave the table unopened',
  async (mode) => {
    await using s = await openGameMenu('connect-four');
    const ui = await s.read((world) => actorUi(world, 'alice'));
    await s.apply(tap, Handles.gameChoiceSettings(mode));
    await ui.get('game-session-create').expect.visible();
    const current = await s.read(
      async (world) => (await gameSessionView(world, 'alice')).current
    );
    expect(current).toBeNull();
  },
  120_000
);

test('Stop search and Back both retrace a quick launch', async () => {
  await using s = await openGameMenu('chess');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(tap, Handles.gameChoice('multiplayer'));
  await ui.get('multiplayer-waiting').expect.visible();
  await s.apply(tap, 'multiplayer-stop');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test.each(['quick', 'configured'])(
  'matched Chess keeps the %s launch path through a draw offer and restore',
  async (entry) => {
    await using s = await openGameMenu('chess');
    const ui = await s.read((world) => actorUi(world, 'alice'));
    if (entry === 'quick')
      await s.apply(tap, Handles.gameChoice('multiplayer'));
    else {
      await s.apply(tap, Handles.gameChoiceSettings('multiplayer'));
      await s.apply(requestGameOpponent, 'alice', '5+0');
    }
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
    if (entry === 'configured') {
      await ui.get('multiplayer-find').expect.visible();
      await s.apply(goBackInGame, 'alice');
    }
    await ui.get(Handles.gameChoices).expect.visible();
  },
  120_000
);
