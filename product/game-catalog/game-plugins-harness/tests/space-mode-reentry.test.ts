import { expect, test } from 'bun:test';
import { waitingSearchCount } from '@product/game-matchmaking-harness/multiplayer-reads';
import { seekGameOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import {
  goBackInGame,
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { operateGameSession } from '@product/game-session-harness/game-session-controls';
import { joinGameSessions } from '@product/game-session-harness/game-session-lineup';
import { gameSessionScreen } from '@product/game-session-harness/game-session-places';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { attemptGameSession } from '@product/game-session-harness/game-session-ui';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { bringToFront } from '@product/test-world-harness/observations';
import { openConformanceHarness } from './conformance-world';

const tap = scenarioAction({
  name: 'tapModeControl',
  act: async (s, handle: string) =>
    (await actorUi(s, 'alice')).get(handle).tap(),
});

async function openMode(screen: string) {
  const s = await openConformanceHarness();
  try {
    await s.apply(startSpace, 'alice');
    await s.apply(pickGame, 'alice', 'chess');
    await s.apply(openGameChoice, 'alice', screen);
    return s;
  } catch (error) {
    await s[Symbol.asyncDispose]();
    throw error;
  }
}

type World = Awaited<ReturnType<typeof openMode>>;

async function screenBecomes(s: World, screen: 'setup' | 'play') {
  return s.until((world) => gameSessionScreen(world, 'alice'), {
    pred: (shown) => shown === screen,
  });
}

async function leaveAndReturn(s: World, screen: string) {
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
  await s.apply(openGameChoice, 'alice', screen);
}

async function resignBotGame(s: World) {
  await s.apply(tap, 'game-session-start');
  await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (view) => view.current?.status === 'active',
  });
  await screenBecomes(s, 'play');
  await s.apply(operateGameSession, 'alice', { operation: 'resign' });
  await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (view) => view.current?.status === 'completed',
  });
}

test('Play Bots runs main, Setup and Play in one line, Back retracing it', async () => {
  await using s = await openMode('vs-bot');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  expect(await screenBecomes(s, 'setup')).toBe('setup');
  await resignBotGame(s);
  expect(await screenBecomes(s, 'play')).toBe('play');
  await ui.get('game-session-result-headline').expect.visible();
  await s.apply(goBackInGame, 'alice');
  expect(await screenBecomes(s, 'setup')).toBe('setup');
  await ui.get('game-session-start').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test('a bot game that ended is gone when Play Bots is opened again', async () => {
  await using s = await openMode('vs-bot');
  await resignBotGame(s);
  await s.apply(goBackInGame, 'alice');
  await screenBecomes(s, 'setup');
  await leaveAndReturn(s, 'vs-bot');
  expect(await screenBecomes(s, 'setup')).toBe('setup');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get('game-session-start').expect.visible();
}, 120_000);

test('a friend game set up and left opens Play with friends on its start', async () => {
  await using s = await openMode('vs-human');
  await s.apply(tap, 'game-session-create');
  await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (view) => view.current?.status === 'configuring',
  });
  await leaveAndReturn(s, 'vs-human');
  await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (view) => view.current === null,
  });
  expect(await screenBecomes(s, 'setup')).toBe('setup');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get('game-session-create').expect.visible();
}, 120_000);

test('Find opponents runs main, Setup and Play in one line, Back stopping the search', async () => {
  await using s = await openConformanceHarness();
  await s.apply(seekGameOpponent, 'alice', 'chess');
  await s.until(waitingSearchCount, { pred: (waiting) => waiting === 1 });
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get('multiplayer-waiting').expect.visible();
  await s.apply(goBackInGame, 'alice');
  await ui.get('multiplayer-find').expect.visible();
  expect(
    await s.until(waitingSearchCount, { pred: (waiting) => waiting === 0 })
  ).toBe(0);
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test('puzzles always open setup and return there after play', async () => {
  await using s = await openMode('puzzle');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get(Handles.chessPuzzleStart).expect.visible();
  await ui.get(Handles.chessPuzzleBoardFrame).expect.hidden();
  await s.apply(tap, Handles.chessPuzzleStart);
  await ui.get(Handles.chessPuzzleBoardFrame).expect.visible();
  await s.apply(goBackInGame, 'alice');
  await ui.get('game-back-confirm').expect.hidden();
  await ui.get(Handles.chessPuzzleStart).expect.visible();
  await ui.get(Handles.chessPuzzleBoardFrame).expect.hidden();
  await s.apply(goBackInGame, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);

test('friends keeps one setup until play, and cancellation returns directly to the menu', async () => {
  await using s = await openMode('vs-human');
  const ui = await s.read((world) => actorUi(world, 'alice'));
  await ui.get('game-session-setup-seats').expect.visible();
  expect(
    await s.read(
      async (world) => (await gameSessionView(world, 'alice')).current
    )
  ).toBeNull();
  await leaveAndReturn(s, 'vs-human');
  await ui.get('game-session-setup-seats').expect.visible();
  await s.apply(tap, 'game-session-create');
  const table = await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (view) =>
      view.current?.status === 'configuring' && view.current.ready.length === 1,
  });
  expect(table.current?.ready).toEqual(['white']);
  await ui.get('game-session-setup-seats').expect.visible();
  await s.apply(operateGameSession, 'alice', { operation: 'cancel' });
  await ui.get(Handles.gameChoices).expect.visible();
  await ui.get('game-session-cancel-done').expect.hidden();
  await s.apply(openGameChoice, 'alice', 'vs-human');
  await ui.get('game-session-setup-seats').expect.visible();
  await ui.get('game-session-create').expect.visible();
  await s.apply(tap, 'friend-device-local');
  await s.apply(tap, 'game-session-create');
  expect(await screenBecomes(s, 'play')).toBe('play');
}, 120_000);

test('the other player returns straight to the menu when the host cancels setup', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(pickGame, 'alice', 'chess');
  await s.apply(openGameChoice, 'alice', 'vs-human');
  await s.apply(joinGameSessions, 'chess', 'alice', 'bob');
  await s.read(bringToFront, 'alice');
  await s.apply(tap, 'game-session-create');
  await s.read(bringToFront, 'bob');
  const bob = await s.read(actorUi, 'bob');
  await bob.get('game-session-setup-seats').expect.visible();
  await s.read(bringToFront, 'alice');
  await s.apply(attemptGameSession, 'alice', { operation: 'cancel' });
  await s.read(bringToFront, 'bob');
  await bob.get(Handles.gameChoices).expect.visible();
  await bob.get('game-session-result-headline').expect.hidden();
  await s.read(bringToFront, 'alice');
  const alice = await s.read(actorUi, 'alice');
  await alice.get(Handles.gameChoices).expect.visible();
  await s.apply(openGameChoice, 'alice', 'vs-human');
  await s.read(bringToFront, 'bob');
  await bob.get('play-friend-mode').expect.visible();
}, 120_000);
