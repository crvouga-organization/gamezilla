import { expect, test } from 'bun:test';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import {
  goBackInGame,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { operateGameSession } from '@product/game-session-harness/game-session-controls';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { openConformanceHarness } from './conformance-world';

const tap = scenarioAction({
  name: 'tapBotGameControl',
  act: async (s, handle: string) =>
    (await actorUi(s, 'alice')).get(handle).tap(),
});

async function openPlayBots(game: string) {
  const s = await openConformanceHarness();
  try {
    await s.apply(startSpace, 'alice');
    await s.apply(pickGame, 'alice', game);
    await s.apply(openGameChoice, 'alice', 'vs-bot');
    return s;
  } catch (error) {
    await s[Symbol.asyncDispose]();
    throw error;
  }
}

type World = Awaited<ReturnType<typeof openPlayBots>>;

async function underWay(s: World) {
  const seen = await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (view) => view.current?.status === 'active',
  });
  const game = seen.current;
  if (game === null) throw new Error('No game session is under way');
  return game;
}

// regression: bot-game-start-needs-six-taps
test.each(['chess', 'hearts'])(
  '%s against bots is under way one press after choosing Play Bots',
  async (id) => {
    await using s = await openPlayBots(id);
    const ui = await s.read((world) => actorUi(world, 'alice'));
    expect((await s.read(gameSessionView, 'alice')).current).toBeNull();
    expect(await ui.get('game-session-ready').isVisible()).toBe(false);
    await s.apply(tap, 'game-session-start');
    const game = await underWay(s);
    expect(game.mode).toBe('vs-bot');
    const kinds: string[] = game.sides.map((side) => game[side].kind);
    expect(kinds).toEqual(['person', ...game.sides.slice(1).map(() => 'bot')]);
    expect(game.ready).toContain('white');
  },
  120_000
);

test('bot strength and time are editable together before starting a game', async () => {
  await using s = await openPlayBots('chess');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get('game-session-create').expect.hidden();
  await ui.get('game-session-timed').expect.hidden();
  await s.apply(tap, 'play-bots-black-difficulty-hard');
  await s.apply(tap, 'play-bots-settings');
  await s.apply(tap, 'game-session-timed');
  expect((await s.read(gameSessionView, 'alice')).current).toBeNull();
  await s.apply(tap, 'game-session-start');
  const game = await underWay(s);
  expect(game.difficulty.black).toBe('hard');
  expect(game.minutes).toBe(5);
}, 120_000);

test('the side chosen before a bot game is the side played', async () => {
  await using s = await openPlayBots('chess');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  const side = ui.get('game-session-play-as');
  await s.apply(tap, 'play-bots-black-difficulty-hard');
  await s.apply(tap, 'play-bots-settings');
  expect(await side.attribute('data-value')).toBe('white');
  for (const pressed of ['black', 'white', 'black']) {
    await s.apply(tap, `game-session-play-as-${pressed}`);
    expect(await side.attribute('data-value')).toBe(pressed);
  }
  const strength = ui.get('play-bots-white-difficulty-hard');
  expect(await strength.attribute('aria-checked')).toBe('true');
  await s.apply(tap, 'game-session-start');
  const game = await underWay(s);
  expect(game.sides.map((played) => game[played].kind)).toEqual([
    'bot',
    'person',
  ]);
  expect(game.difficulty.white).toBe('hard');
}, 120_000);

test('a rematch starts in one press and a new game is one press from being played', async () => {
  await using s = await openPlayBots('chess');
  await s.apply(tap, 'game-session-start');
  const first = await underWay(s);
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(tap, 'play-bots-resign-now');
  await s.apply(tap, 'game-session-resign-confirm');
  await ui.get('play-bots-outcome').expect.visible();
  await ui.get('game-result-close').expect.hidden();
  await ui.get('game-session-resign-done').expect.hidden();
  await s.apply(tap, 'game-session-rematch');
  const rematch = await underWay(s);
  expect(rematch.id).not.toBe(first.id);
  await s.apply(operateGameSession, 'alice', { operation: 'resign' });
  await s.apply(tap, 'game-session-new');
  await s.apply(tap, 'game-session-start');
  const next = await underWay(s);
  expect([first.id, rematch.id]).not.toContain(next.id);
  expect(next.black.kind).toBe('bot');
  await s.apply(operateGameSession, 'alice', { operation: 'resign' });
  await s.apply(tap, 'game-session-back');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test('looking at Play Bots and going back leaves no set-up for the next game', async () => {
  await using s = await openPlayBots('chess');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get('game-session-start').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
  await s.apply(goBackInGame, 'alice');
  await s.apply(pickGame, 'alice', 'connect-four');
  await s.apply(openGameChoice, 'alice', 'vs-bot');
  await ui.get('play-bots-mode').expect.text('Connect Four', { exact: false });
  await ui.get('game-session-start').expect.visible();
  await ui.get('play-bots-setup-seats').expect.visible();
  const seen = await s.read(gameSessionView, 'alice');
  expect(seen.current).toBeNull();
  expect(seen.history).toEqual([]);
}, 120_000);

test('a game with a fleet to arrange enters its placement phase in play after Start game', async () => {
  await using s = await openPlayBots('battleship');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get('game-session-setup').expect.hidden();
  await ui.get('game-session-setup-random').expect.hidden();
  await ui.get('game-session-start').expect.visible();
  await ui.get('game-session-create').expect.hidden();
  await s.apply(tap, 'game-session-start');
  const started = await underWay(s);
  expect(started.mode).toBe('vs-bot');
  expect(started.setupReady).toEqual(['black']);
  await ui.get('game-session-setup').expect.visible();
  await ui.get('game-session-setup-random').expect.visible();
  await s.apply(tap, 'game-session-setup-random');
  await s.apply(tap, 'game-session-setup-choose');
  const playing = await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (view) => view.current?.setupReady?.length === 2,
  });
  expect(playing.current?.setupReady).toEqual(['white', 'black']);
  await ui.get('game-session-board').expect.visible();
}, 120_000);

function arenaOf(gameId: string, fen: string): unknown {
  const client = GAME_CLIENT_DEFINITIONS.find((game) => game.id === gameId);
  const option = client?.presentation?.frame.options.find(
    (group) => group.id === 'arena'
  );
  return option?.read(fen);
}

test('Light Cycles configures player count and Arena before setup, including after New game and in local friend play', async () => {
  await using s = await openPlayBots('light-cycles');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get(Handles.gameModes).expect.visible();
  await ui.get('game-session-option-arena').expect.visible();
  await s.apply(tap, 'game-session-option-arena');
  await s.apply(tap, 'game-session-option-arena-labyrinth');
  await s.apply(tap, Handles.gameMode('light-cycles-3'));
  await s.apply(tap, 'game-session-start');
  const first = await underWay(s);
  expect(first.sides).toHaveLength(3);
  expect(arenaOf('light-cycles-3', first.fen)).toBe('labyrinth');

  await s.apply(operateGameSession, 'alice', { operation: 'resign' });
  await s.apply(tap, 'game-session-new');
  await ui.get(Handles.gameModes).expect.visible();
  await ui.get('game-session-option-arena').expect.visible();
  await ui.get('play-bots-cancel').expect.hidden();
  await s.apply(tap, 'game-session-option-arena');
  await s.apply(tap, 'game-session-option-arena-speedway');
  await s.apply(tap, 'game-session-start');
  const second = await underWay(s);
  expect(second.id).not.toBe(first.id);
  expect(arenaOf('light-cycles-3', second.fen)).toBe('speedway');

  await s.apply(operateGameSession, 'alice', { operation: 'resign' });
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
  await s.apply(openGameChoice, 'alice', 'vs-human');
  await s.apply(tap, Handles.gameMode('light-cycles'));
  await s.apply(tap, 'friend-device-local');
  await ui.get('game-session-option-arena').expect.visible();
  await s.apply(tap, 'game-session-option-arena');
  await s.apply(tap, 'game-session-option-arena-labyrinth');
  await s.apply(tap, 'game-session-create');
  const local = await underWay(s);
  expect(local.mode).toBe('vs-human');
  expect(local.black.kind).toBe('local');
  expect(arenaOf('light-cycles', local.fen)).toBe('labyrinth');
}, 120_000);
