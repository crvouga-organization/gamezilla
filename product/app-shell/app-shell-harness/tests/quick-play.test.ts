import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { searchPeople } from '@product/app-shell-harness/account-gestures';
import { APP_COMPOSITION } from '@product/app-shell-harness/app-composition';
import { CHESS_HARNESS_GAME } from '@product/chess-root-harness/chess-harness-game';
import { CONNECT_FOUR_HARNESS_GAME } from '@product/connect-four-harness/connect-four-harness-game';
import { multiplayerView } from '@product/game-matchmaking-harness/multiplayer-reads';
import { openSpaceMode } from '@product/game-session-harness/game-navigation';
import { operateGameSession } from '@product/game-session-harness/game-session-controls';
import {
  gameSessionView,
  readGameSessionProbe,
} from '@product/game-session-harness/game-session-probe';
import { registerHarnessGames } from '@product/game-session-harness/harness-game-of';
import {
  openSpacesTab,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { hostedSpaceCount } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { openHarness } from './open-app-harness';

registerHarnessGames(APP_COMPOSITION, [
  CHESS_HARNESS_GAME,
  CONNECT_FOUR_HARNESS_GAME,
]);

const LESSON = 'play-bots-learn';
const OPENING_MS = 60_000;
const OPENS = { timeoutMs: OPENING_MS };
type World = Awaited<ReturnType<typeof openHarness>>;

const tap = scenarioAction({
  name: 'tapQuickPlayControl',
  act: async (s, handle: string) =>
    (await actorUi(s, 'alice')).get(handle).tap(),
});

const searchFor = scenarioAction({
  name: 'searchForGame',
  act: async (s, name: string) => searchPeople(name)(await actorUi(s, 'alice')),
});

async function playFound(s: World, game: string) {
  await s.apply(openSpacesTab, 'alice');
  await s.apply(searchFor, game.replace('-', ' '));
  await s.apply(tap, `game-found-${game}`);
}

async function underWay(s: World) {
  const seen = await s.until((world) => readGameSessionProbe(world, 'alice'), {
    maxMs: OPENING_MS,
    pred: (view) => view?.current?.status === 'active',
  });
  return present(seen?.current, 'a game under way');
}

const ui = (s: World) => s.read(actorUi, 'alice');

async function onlineGames(s: World) {
  await s.apply(openSpacesTab, 'alice');
  await s.apply(tap, Handles.spacesGamesTab);
  await s.apply(tap, 'browse-mode-online');
}

test('Online starts a casual Connect Four search at the displayed clock and supports cancel', async () => {
  await using s = await openHarness();
  await onlineGames(s);
  await s.apply(tap, 'browse-game-connect-four');
  const found = await s.until((world) => multiplayerView(world, 'alice'), {
    maxMs: OPENING_MS,
    pred: (state) => state.search?.standing === 'waiting',
  });
  expect(found.search).toMatchObject({
    standing: 'waiting',
    stakes: 'casual',
    time_control: 'connect-four/5+0',
  });
  await s.apply(tap, 'multiplayer-cancel-search');
  const ended = await s.until((world) => multiplayerView(world, 'alice'), {
    maxMs: OPENING_MS,
    pred: (state) => state.search?.standing !== 'waiting',
  });
  expect(ended.search?.standing).not.toBe('waiting');
}, 120_000);

test('Online settings opens the ordinary match options without joining the pool', async () => {
  await using s = await openHarness();
  await onlineGames(s);
  await s.apply(tap, 'match-settings-connect-four');
  await (await ui(s)).get('multiplayer-find').expect.visible(OPENS);
  expect((await s.read(multiplayerView, 'alice')).search).toBeNull();
}, 120_000);

test('a newcomer meets an easy bot, and everyone else their own last settings', async () => {
  await using s = await openHarness();
  await playFound(s, 'chess');
  expect((await underWay(s)).difficulty.black).toBe('easy');
  await s.apply(operateGameSession, 'alice', { operation: 'resign' });
  await s.apply(tap, 'game-session-new');
  await s.apply(tap, 'play-bots-black-difficulty-hard');
  await s.apply(tap, 'game-session-start');
  await underWay(s);
  await s.apply(operateGameSession, 'alice', { operation: 'resign' });

  await playFound(s, 'chess');
  expect((await underWay(s)).difficulty.black).toBe('hard');
}, 120_000);

test('Play now opens an Easy board directly in the current space', async () => {
  await using s = await openHarness();
  await s.apply(startSpace, 'alice');
  await s.apply(openSpacesTab, 'alice');
  await s.apply(tap, Handles.spacesGamesTab);
  await s.apply(tap, 'browse-game-connect-four');
  const game = await underWay(s);
  expect(game.difficulty.black).toBe('easy');
  await (await ui(s)).get('game-session-board-column-4').expect.visible(OPENS);
  await (await ui(s)).get('game-session-start').expect.hidden();
  await s.apply(openSpacesTab, 'alice');
  await s.apply(tap, Handles.spacesActiveTab);
  expect(await s.read(hostedSpaceCount, 'alice')).toBe(1);
}, 120_000);

test('a game found by name is played in the space already hosted', async () => {
  await using s = await openHarness();
  await s.apply(startSpace, 'alice');
  await playFound(s, 'connect-four');
  await underWay(s);
  await (await ui(s)).get('game-session-board-column-4').expect.visible(OPENS);
  await s.apply(openSpacesTab, 'alice');
  await s.apply(tap, Handles.spacesActiveTab);
  expect(await s.read(hostedSpaceCount, 'alice')).toBe(1);
}, 120_000);

test('a game under way is shown again, never replaced by another found by name', async () => {
  await using s = await openHarness();
  await playFound(s, 'chess');
  const first = await underWay(s);
  await playFound(s, 'connect-four');
  await (await ui(s)).get('space-still-playing').expect.visible(OPENS);
  expect((await underWay(s)).id).toBe(first.id);
}, 120_000);

test('how to play is offered beside the first game of a kind and not again', async () => {
  await using s = await openHarness();
  await playFound(s, 'connect-four');
  await underWay(s);
  await (await ui(s)).get(LESSON).expect.visible(OPENS);
  await s.apply(operateGameSession, 'alice', { operation: 'resign' });
  await playFound(s, 'connect-four');
  await underWay(s);
  await (await ui(s)).get(LESSON).expect.hidden();
}, 120_000);

test('the ordinary way to Play Bots still waits for its own start', async () => {
  await using s = await openHarness();
  await s.apply(startSpace, 'alice');
  await s.apply(openSpaceMode, 'alice', 'vs-bot', 'chess');
  await (await ui(s)).get('game-session-start').expect.visible(OPENS);
  expect((await s.read(gameSessionView, 'alice')).current).toBeNull();
}, 120_000);

test('a game played alone opens on a puzzle', async () => {
  await using s = await openHarness();
  await playFound(s, 'sokoban');
  await (await ui(s)).get('sokoban-board').expect.visible(OPENS);
}, 120_000);
