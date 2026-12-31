import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { searchPeople } from '@product/app-shell-harness/account-gestures';
import { readGameSessionProbe } from '@product/game-session-harness/game-session-probe';
import {
  joinViaLink,
  openSpacesTab,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openHarness } from './open-app-harness';

const OPENING_MS = 60_000;
type World = Awaited<ReturnType<typeof openHarness>>;

const tap = scenarioAction({
  name: 'tapFoundGame',
  act: async (s, handle: string) =>
    (await actorUi(s, 'alice')).get(handle).tap(),
});

const searchFor = scenarioAction({
  name: 'searchForAnyGame',
  act: async (s, name: string) => searchPeople(name)(await actorUi(s, 'alice')),
});

async function playFound(s: World, game: string) {
  await s.apply(openSpacesTab, 'alice');
  await s.apply(searchFor, game.replace('-', ' '));
  await s.apply(tap, `game-found-${game}`);
}

async function boardOf(s: World, person: string) {
  const seen = await s.until((world) => readGameSessionProbe(world, person), {
    maxMs: OPENING_MS,
    pred: (view) =>
      view?.connected === true && view.current?.status === 'active',
  });
  return present(seen?.current, 'a game under way').id;
}

async function playingChess() {
  const s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  await playFound(s, 'chess');
  const solo = await s.until((world) => readGameSessionProbe(world, 'alice'), {
    maxMs: OPENING_MS,
    pred: (view) => view?.current?.status === 'active',
  });
  const played = present(solo?.current, 'a game on this device').id;
  const link = present(await s.read(readSpaceLink, 'alice'), 'a space link');
  expect(await boardOf(s, 'alice')).toBe(played);
  return Object.assign(s, { played, link });
}

test('a friend who joins a game found by name sees its board', async () => {
  await using s = await playingChess();
  await s.apply(joinViaLink, 'bob', s.link);
  expect(await boardOf(s, 'bob')).toBe(s.played);
}, 120_000);

test('a connected player is shown their game again, never another one found by name', async () => {
  await using s = await playingChess();
  await playFound(s, 'connect-four');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('space-still-playing').expect.visible({
    timeoutMs: OPENING_MS,
  });
  expect(await boardOf(s, 'alice')).toBe(s.played);
}, 120_000);
