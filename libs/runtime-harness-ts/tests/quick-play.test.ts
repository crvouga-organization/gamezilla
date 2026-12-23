import '@libs/harness-ts/preload';

import { expect, test } from 'bun:test';
import {
  openGameChoice,
  pickGame,
} from '@libs/game-session-harness-ts/game-navigation';
import { operateGameSession } from '@libs/game-session-harness-ts/game-session-controls';
import {
  gameSessionView,
  readGameSessionProbe,
} from '@libs/game-session-harness-ts/game-session-probe';
import { actorUi, scenarioAction } from '@libs/harness-ts/actor-ui';
import {
  openSpacesTab,
  startSpace,
} from '@libs/spaces-harness-ts/space-actions';
import { hostedSpaceCount } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { openHarness } from './open-app-harness';

const LESSON = 'play-bots-learn';
const OPENING_MS = 60_000;
const OPENS = { timeoutMs: OPENING_MS };
type World = Awaited<ReturnType<typeof openHarness>>;

const tap = scenarioAction({
  name: 'tapQuickPlayControl',
  act: async (s, handle: string) =>
    (await actorUi(s, 'alice')).get(handle).tap(),
});

async function quickPlay(s: World, game: string, kind?: string) {
  await s.apply(openSpacesTab, 'alice');
  if (kind !== undefined) await s.apply(tap, Handles.quickPlayWith(kind));
  await s.apply(tap, Handles.quickPlay(game));
}

async function underWay(s: World) {
  const seen = await s.until((world) => readGameSessionProbe(world, 'alice'), {
    maxMs: OPENING_MS,
    pred: (view) => view?.current?.status === 'active',
  });
  return present(seen?.current, 'a game under way');
}

const ui = (s: World) => s.read(actorUi, 'alice');

test('a newcomer meets an easy bot, and everyone else their own last settings', async () => {
  await using s = await openHarness();
  await quickPlay(s, 'chess');
  expect((await underWay(s)).difficulty.black).toBe('easy');
  await s.apply(operateGameSession, 'alice', { operation: 'resign' });
  await s.apply(tap, 'game-session-new');
  await s.apply(tap, 'play-bots-black-difficulty-hard');
  await s.apply(tap, 'game-session-start');
  await underWay(s);
  await s.apply(operateGameSession, 'alice', { operation: 'resign' });

  await quickPlay(s, 'chess');
  expect((await underWay(s)).difficulty.black).toBe('hard');
}, 120_000);

test('a game from home is played in the space already hosted', async () => {
  await using s = await openHarness();
  await s.apply(startSpace, 'alice');
  await quickPlay(s, 'connect-four');
  await underWay(s);
  await (await ui(s)).get('game-session-board-column-4').expect.visible(OPENS);
  await s.apply(openSpacesTab, 'alice');
  expect(await s.read(hostedSpaceCount, 'alice')).toBe(1);
}, 120_000);

test('a game under way is shown again, never replaced from home', async () => {
  await using s = await openHarness();
  await quickPlay(s, 'chess');
  const first = await underWay(s);
  await quickPlay(s, 'connect-four');
  await (await ui(s)).get('space-still-playing').expect.visible(OPENS);
  expect((await underWay(s)).id).toBe(first.id);
}, 120_000);

test('how to play is offered beside the first game of a kind and not again', async () => {
  await using s = await openHarness();
  await quickPlay(s, 'connect-four');
  await underWay(s);
  await (await ui(s)).get(LESSON).expect.visible(OPENS);
  await s.apply(operateGameSession, 'alice', { operation: 'resign' });
  await quickPlay(s, 'connect-four');
  await underWay(s);
  await (await ui(s)).get(LESSON).expect.hidden();
}, 120_000);

test('the ordinary way to Play Bots still waits for its own start', async () => {
  await using s = await openHarness();
  await s.apply(startSpace, 'alice');
  await s.apply(pickGame, 'alice', 'chess');
  await s.apply(openGameChoice, 'alice', 'vs-bot');
  await (await ui(s)).get('game-session-start').expect.visible(OPENS);
  expect((await s.read(gameSessionView, 'alice')).current).toBeNull();
}, 120_000);

test('choosing people opens the search for an opponent', async () => {
  await using s = await openHarness();
  await quickPlay(s, 'chess', 'person');
  await (await ui(s)).get('multiplayer-find').expect.visible(OPENS);
}, 120_000);

test('a game played alone opens on a puzzle', async () => {
  await using s = await openHarness();
  await quickPlay(s, 'sokoban');
  await (await ui(s)).get('sokoban-board').expect.visible(OPENS);
}, 120_000);

test('a game that cannot be played with people stays in place and does nothing', async () => {
  await using s = await openHarness();
  await s.apply(openSpacesTab, 'alice');
  await s.apply(tap, Handles.quickPlayWith('person'));
  const sokoban = (await ui(s)).get(Handles.quickPlay('sokoban'));
  expect(await sokoban.attribute('aria-disabled')).toBe('true');
  await sokoban.tap();
  await sokoban.expect.visible();
}, 120_000);
