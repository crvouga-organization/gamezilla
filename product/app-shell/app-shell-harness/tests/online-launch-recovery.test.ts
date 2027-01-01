import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { APP_COMPOSITION } from '@product/app-shell-harness/app-composition';
import { changeAvailableSpace } from '@product/app-shell-harness/device-layout';
import {
  givenOpponentSearch,
  pairGameOpponents,
} from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  multiplayerView,
  storedMultiplayerSnapshot,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import {
  openSpacesTab,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import {
  partition,
  restartApp,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import {
  type OpenHarness,
  openHarness,
} from '@product/test-world-harness/open-harness';
import {
  cancel,
  duringLaunch,
  duringNewOpponent,
  fresh,
  noSearch,
  online,
  preferRated,
  searchOf,
  staysWaiting,
  tap,
  VISIT_MS,
  waiting,
} from './quick-match-helpers';

const QUICK = 'connect-four/5+0';
const browserBack = scenarioAction({
  name: 'browserBackFromOnline',
  act: (world) =>
    present(world.actors.get('alice'), 'Alice’s browser').goBack(),
});

async function expectRatedSettings(s: OpenHarness) {
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-find').expect.visible();
  expect(await ui.get('multiplayer-clock-select').attribute('data-value')).toBe(
    '3+2'
  );
  expect(
    await ui.get('multiplayer-stakes-rated').attribute('aria-checked')
  ).toBe('true');
}

async function restoreBeforeRelease(s: OpenHarness) {
  expect(await s.read(searchOf)).toBeNull();
  await s.apply(partition, 'alice');
  await s.never(waitingSearchCount, { forMs: 2000, stepMs: 200 });
  await s.apply(restoreActorConnection, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-error').expect.visible();
  await expectRatedSettings(s);
  expect(await s.read(waitingSearchCount)).toBe(0);
}

test.each(['reconnect and Back', 'app restart'] as const)(
  'late Online POST cannot start a search after %s',
  async (action) => {
    await using s = await fresh();
    await preferRated(s);
    await duringLaunch(s, 'find', async () => {
      if (action === 'app restart') {
        await s.apply(restartApp, 'alice');
        await expectRatedSettings(s);
      } else {
        await restoreBeforeRelease(s);
        await s.apply(tap, Handles.navBack);
        const ui = await s.read(actorUi, 'alice');
        await ui.get(Handles.gameChoices).expect.visible();
      }
      expect(await s.read(waitingSearchCount)).toBe(0);
    });
    await s.never(waitingSearchCount, { forMs: VISIT_MS, stepMs: 200 });
    expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-waiting').expect.hidden();
    if (action === 'app restart') await expectRatedSettings(s);
    else await ui.get(Handles.gameChoices).expect.visible();
  },
  120_000
);

test('late Online POST cannot override a rated search chosen after reconnect', async () => {
  await using s = await fresh();
  await preferRated(s);
  await duringLaunch(s, 'find', async () => {
    await restoreBeforeRelease(s);
    await s.apply(tap, 'multiplayer-find');
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-search-description').expect.text('3+2', {
      exact: false,
    });
  });
  const search = await waiting(s, 'connect-four/3+2', 'rated');
  await staysWaiting(s, search);
  await cancel(s, search);
}, 120_000);

async function prepareOpponent(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(startSpace, 'bob');
  present(await s.read(readSpaceLink, 'bob'), 'Bob’s shared space');
}

async function startOnline(s: OpenHarness) {
  await online(s);
  await s.apply(tap, 'browse-game-connect-four');
  return waiting(s, QUICK);
}

test('browser Back stops a confirmed desktop guest search before another player joins', async () => {
  await using s = await fresh();
  await s.apply(changeAvailableSpace, 'alice', 1440, 900);
  await prepareOpponent(s);
  await startOnline(s);
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-cancel-search').expect.visible();
  await s.apply(browserBack);
  await ui.get('multiplayer-waiting').expect.hidden();
  await s.until(waitingSearchCount, { maxMs: 4000, pred: (n) => n === 0 });
  await s.apply(givenOpponentSearch, 'bob', QUICK);
  await s.apply(pairGameOpponents, 'bob', true);
  expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
  expect(await s.read(waitingSearchCount)).toBe(1);
}, 120_000);

test('browser Back through document history ends the confirmed search and returns to game choices', async () => {
  const original = window.location.href;
  const state: unknown = window.history.state;
  const system = defineProductSystem({
    ...APP_COMPOSITION,
    host: { ...APP_COMPOSITION.host, documentHistory: true },
  });
  try {
    window.history.replaceState(null, '', '/');
    await using s = await openHarness(system, { mode: 'fast', seed: 1 });
    await s.apply(changeAvailableSpace, 'alice', 1440, 900);
    const id = await startOnline(s);
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-cancel-search').expect.visible();
    const room = window.location.pathname;
    expect(room).toStartWith('/space/');
    const WindowEvent = eventConstructor(window);
    window.history.back();
    window.dispatchEvent(new WindowEvent('popstate'));
    expect(window.location.pathname).toBe(room);
    await ui.get(Handles.gameChoices).expect.visible();
    await ui.get('multiplayer-waiting').expect.hidden();
    await s.until(searchOf, {
      maxMs: 4000,
      pred: (row) => row?.search_id === id && row.standing === 'ended',
    });
    expect(await s.read(waitingSearchCount)).toBe(0);
    expect(window.location.pathname).toBe(room);
  } finally {
    window.history.replaceState(state, '', original);
  }
}, 120_000);

async function finishOnline(s: OpenHarness) {
  await preferRated(s);
  const first = await startOnline(s);
  await prepareOpponent(s);
  await s.apply(givenOpponentSearch, 'bob', QUICK);
  await s.apply(pairGameOpponents, 'alice', true);
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-game').expect.visible({ timeoutMs: VISIT_MS });
  const { game, search } = await s.read(multiplayerView, 'alice');
  expect(game).toMatchObject({ outcome: 'ongoing', time_control: QUICK });
  expect(search).toMatchObject({ search_id: first, standing: 'matched' });
  await s.advanceTime(36_000);
  await ui.get('game-result-close').expect.visible();
  expect((await s.read(multiplayerView, 'alice')).game).toMatchObject({
    id: game?.id,
    outcome: 'aborted',
  });
  return first;
}

async function expectFreshSearch(s: OpenHarness, first: string) {
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-cancel-search').expect.visible();
  await ui.get('game-result-close').expect.hidden();
  const next = await waiting(s, QUICK);
  expect(next).not.toBe(first);
  await cancel(s, next);
}

test('New opponent starts a distinct search on the finished game’s casual terms', async () => {
  await using s = await fresh();
  const first = await finishOnline(s);
  await s.apply(tap, 'multiplayer-new-opponent');
  await expectFreshSearch(s, first);
}, 120_000);

test.each(['restarting in Games', 'opening Chess settings'] as const)(
  'New opponent cannot restart on reconnect after %s',
  async (departure) => {
    await using s = await fresh();
    await finishOnline(s);
    await duringNewOpponent(s, async () => {
      await s.apply(partition, 'alice');
      await s.never(waitingSearchCount, { forMs: 1000, stepMs: 200 });
    });
    if (departure === 'restarting in Games') {
      await s.apply(openSpacesTab, 'alice');
      await s.apply(restartApp, 'alice');
    } else {
      await online(s);
      await s.apply(tap, 'match-settings-chess');
    }
    const ui = await s.read(actorUi, 'alice');
    const destination = ui.get(
      departure === 'restarting in Games'
        ? Handles.spacesGamesTab
        : 'multiplayer-find'
    );
    await destination.expect.visible();
    await s.never(waitingSearchCount, { forMs: 31_000, stepMs: 500 });
    await s.apply(restoreActorConnection, 'alice');
    await s.never(waitingSearchCount, { forMs: VISIT_MS, stepMs: 200 });
    await destination.expect.visible();
    await ui.get('multiplayer-waiting').expect.hidden();
    const { games } = await s.read(storedMultiplayerSnapshot);
    expect(games.map((game) => game.outcome)).toEqual(['aborted']);
  },
  120_000
);

test.each(['open', 'closed'] as const)(
  'Online after Game over starts a new match search with the result %s',
  async (result) => {
    await using s = await fresh();
    const first = await finishOnline(s);
    if (result === 'closed') await s.apply(tap, 'game-result-close');
    await online(s);
    await s.apply(tap, 'browse-game-connect-four');
    await expectFreshSearch(s, first);
  },
  120_000
);

test('Online after Game over opens the saved match settings for the same game', async () => {
  await using s = await fresh();
  const first = await finishOnline(s);
  await online(s);
  await s.apply(tap, 'match-settings-connect-four');
  await expectRatedSettings(s);
  await s.never(waitingSearchCount, { forMs: VISIT_MS, stepMs: 500 });
  await s.apply(tap, 'multiplayer-find');
  const search = await waiting(s, 'connect-four/3+2', 'rated');
  expect(search).not.toBe(first);
  await cancel(s, search);
}, 120_000);

test.each(['phone', 'desktop'] as const)(
  'opening How it works on %s during first sync keeps the guide open and stops Online',
  async (layout) => {
    await using s = await fresh();
    if (layout === 'desktop')
      await s.apply(changeAvailableSpace, 'alice', 1440, 900);
    await duringLaunch(s, 'sync', async () => {
      await s.apply(tap, 'multiplayer-guide');
      const ui = await s.read(actorUi, 'alice');
      await ui.get('multiplayer-guide-points').expect.visible();
    });
    const ui = await s.read(actorUi, 'alice');
    await noSearch(s, 2000);
    await ui.get('multiplayer-guide-points').expect.visible();
    await ui.key('escape');
    await ui.get('multiplayer-guide-points').expect.hidden();
    await noSearch(s);
    await s.apply(tap, 'multiplayer-find');
    await waiting(s, QUICK);
  },
  120_000
);
