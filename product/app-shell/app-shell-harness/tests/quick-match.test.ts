import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { openAddress } from '@product/app-shell-harness/app-lifecycle';
import { givenOpponentSearch } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  multiplayerView,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import {
  openSpacesTab,
  returnToOwnSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import {
  controlHere,
  deviceControlStatus,
} from '@product/spaces-harness/space-device-control-ui';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import {
  partition,
  restartApp,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness } from './open-app-harness';

const fresh = () => openHarness({ mode: 'fast', seed: 1 });
const VISIT_MS = 15_000;
const tap = scenarioAction({
  name: 'tapMatchControl',
  act: async (world, id: string) =>
    (await actorUi(world, 'alice')).get(id).tap(),
});

async function online(s: OpenHarness) {
  await s.apply(openSpacesTab, 'alice');
  await s.apply(tap, Handles.spacesGamesTab);
  await s.apply(tap, 'browse-mode-online');
}

async function searchOf(world: ProductHarness) {
  return (await multiplayerView(world, 'alice')).search;
}

async function waiting(s: OpenHarness, control: string) {
  const row = await s.until(searchOf, {
    maxMs: VISIT_MS,
    pred: (search) => search?.standing === 'waiting',
  });
  expect(row).toMatchObject({ time_control: control, stakes: 'casual' });
  expect(await s.read(waitingSearchCount)).toBe(1);
  return present(row, 'a waiting search').search_id;
}

async function noSearch(s: OpenHarness, forMs = VISIT_MS) {
  await s.never(searchOf, { forMs, stepMs: 500 });
  expect(await s.read(waitingSearchCount)).toBe(0);
}

async function staysWaiting(s: OpenHarness, searchId: string) {
  await s.never(searchOf, {
    forMs: VISIT_MS,
    stepMs: 500,
    pred: (row) => row?.search_id !== searchId || row.standing !== 'waiting',
  });
  expect(await s.read(waitingSearchCount)).toBe(1);
}

async function cancel(s: OpenHarness, searchId: string) {
  await s.apply(tap, 'multiplayer-cancel-search');
  await s.until(searchOf, {
    maxMs: VISIT_MS,
    pred: (row) => row?.search_id === searchId && row.standing === 'ended',
  });
}

async function chooseThreePlusTwo(s: OpenHarness) {
  await s.apply(tap, 'multiplayer-clock-select');
  await s.apply(tap, 'multiplayer-time-control-3-2');
}

async function duringLaunch<T>(
  s: OpenHarness,
  phase: 'sync' | 'find',
  interrupt: () => Promise<T>,
  game = 'connect-four'
) {
  await online(s);
  const { net, clock } = await s.read((world) => world.harness);
  const path = phase === 'sync' ? '/api/query' : '/api/mutations';
  const visible = phase === 'sync' ? 'multiplayer-find' : 'multiplayer-waiting';
  const ui = await s.read(actorUi, 'alice');
  const started = clock.now();
  const request = net.holdHttp('alice', path);
  try {
    await s.apply(tap, `browse-game-${game}`);
    await s.until(() => request.requestsStarted() > 0, { maxMs: VISIT_MS });
    await ui.get(visible).expect.visible({ timeoutMs: VISIT_MS });
    expect(await s.read(waitingSearchCount)).toBe(0);
    if (phase === 'sync') expect(await s.read(searchOf)).toBeNull();
    const result = await interrupt();
    expect(clock.now() - started).toBeLessThan(VISIT_MS);
    return result;
  } finally {
    net.releaseHttp('alice', path);
  }
}

test.each([
  ['connect-four', 'connect-four/5+0'],
  ['hearts', 'hearts/play'],
  ['pong', 'pong/play'],
] as const)(
  'a first visit to Games starts a casual %s search from the lobby',
  async (game, control) => {
    await using s = await fresh();
    await online(s);
    await s.apply(tap, `browse-game-${game}`);
    await waiting(s, control);
  },
  120_000
);

test('reclaiming control on a following device never starts its earlier search', async () => {
  await using s = await fresh();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  present(await s.read(readSpaceLink, 'alice'), 'a shared space');
  await s.apply(signInWithGoogleAsAccount, 'laptop', 'alice');
  await s.apply(returnToOwnSpace, 'laptop');
  await s.apply(controlHere, 'laptop');
  expect(await s.read(deviceControlStatus, 'laptop')).toBe('controlling');

  await online(s);
  const clock = await s.read((world) => world.harness.clock);
  const started = clock.now();
  await s.apply(tap, 'browse-game-connect-four');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('space-use-this-device').expect.visible({ timeoutMs: VISIT_MS });
  expect(await s.read(deviceControlStatus, 'alice')).toBe('following');
  expect(await s.read(searchOf)).toBeNull();
  await s.apply(controlHere, 'alice');
  expect(await s.read(deviceControlStatus, 'alice')).toBe('controlling');
  expect(clock.now() - started).toBeLessThan(VISIT_MS);
  await noSearch(s);
}, 120_000);

test('a new Online press after Cancel starts a different search', async () => {
  await using s = await fresh();
  await online(s);
  await s.apply(tap, 'browse-game-connect-four');
  const first = await waiting(s, 'connect-four/5+0');
  await cancel(s, first);
  await online(s);
  await s.apply(tap, 'browse-game-connect-four');
  expect(await waiting(s, 'connect-four/5+0')).not.toBe(first);
}, 120_000);

test('Online uses casual 5+0 and preserves the player’s rated 3+2 preference', async () => {
  await using s = await fresh();
  await online(s);
  await s.apply(tap, 'match-settings-connect-four');
  await chooseThreePlusTwo(s);
  await s.apply(tap, 'multiplayer-stakes-rated');
  await s.apply(tap, Handles.navBack);

  await online(s);
  await s.apply(tap, 'browse-game-connect-four');
  await cancel(s, await waiting(s, 'connect-four/5+0'));

  await online(s);
  await s.apply(tap, 'match-settings-connect-four');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-find').expect.visible();
  expect(await ui.get('multiplayer-clock-select').attribute('data-value')).toBe(
    '3+2'
  );
  expect(
    await ui.get('multiplayer-stakes-rated').attribute('aria-checked')
  ).toBe('true');
}, 120_000);

test('choosing another game cannot replace a waiting search', async () => {
  await using s = await fresh();
  await online(s);
  await s.apply(tap, 'browse-game-connect-four');
  const first = await waiting(s, 'connect-four/5+0');
  await online(s);
  await s.apply(tap, 'browse-game-chess');
  await staysWaiting(s, first);
  expect((await s.read(searchOf))?.time_control).toBe('connect-four/5+0');
}, 120_000);

test.each(['clock', 'stakes'] as const)(
  'changing the %s during first sync leaves Find under the player’s control',
  async (choice) => {
    await using s = await fresh();
    await duringLaunch(s, 'sync', async () => {
      if (choice === 'clock') await chooseThreePlusTwo(s);
      else await s.apply(tap, 'multiplayer-stakes-rated');
    });
    await noSearch(s);
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-find').expect.visible();
    if (choice === 'clock') {
      expect(
        await ui.get('multiplayer-clock-select').attribute('data-value')
      ).toBe('3+2');
    } else {
      expect(
        await ui.get('multiplayer-stakes-rated').attribute('aria-checked')
      ).toBe('true');
    }
  },
  120_000
);

test('opening the clock picker during first sync leaves the choice to the player', async () => {
  await using s = await fresh();
  await duringLaunch(s, 'sync', async () => {
    await s.apply(tap, 'multiplayer-clock-select');
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-time-control-3-2').expect.visible();
  });
  await noSearch(s);
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-time-control-3-2').expect.visible();
}, 120_000);

test.each([
  ['light-cycles', 'light-cycles-3'],
  ['word-tiles', 'word-tiles-3'],
  ['quoridor', 'quoridor-four'],
] as const)(
  'switching %s modes during first sync updates the address and survives restart',
  async (game, mode) => {
    await using s = await fresh();
    const selected = async () => {
      const ui = await s.read(actorUi, 'alice');
      await ui.get('multiplayer-find').expect.visible({ timeoutMs: VISIT_MS });
      return ui.get(Handles.gameModes).attribute('data-value');
    };
    const changed = await duringLaunch(
      s,
      'sync',
      async () => {
        expect(await selected()).toBe(game);
        if (game === 'quoridor') await s.apply(tap, Handles.gameModes);
        await s.apply(tap, Handles.gameMode(mode));
        expect(await selected()).toBe(mode);
        const path = await s.read((w) =>
          present(w.actors.get('alice'), 'alice').currentPath()
        );
        return new URLSearchParams(path.split('?')[1]).get('game');
      },
      game
    );
    await s.apply(restartApp, 'alice');
    const restored = await selected();
    expect({ changed, restored }).toEqual({ changed: mode, restored: mode });
    await noSearch(s);
  },
  120_000
);

test('a pending Online press waits for first sync before joining the pool', async () => {
  await using s = await fresh();
  await duringLaunch(s, 'sync', () => noSearch(s, 1000));
  await waiting(s, 'connect-four/5+0');
}, 120_000);

test('after Back and a fresh Online press only the new game starts when sync completes', async () => {
  await using s = await fresh();
  await duringLaunch(s, 'sync', async () => {
    await s.apply(tap, Handles.navBack);
    await online(s);
    await s.apply(tap, 'browse-game-chess');
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-find').expect.visible();
  });
  await waiting(s, '5+0');
}, 120_000);

test.each(['back', 'settings', 'paste', 'reload', 'reconnect'] as const)(
  '%s during first sync cannot revive a pending Online press',
  async (action) => {
    await using s = await fresh();
    await duringLaunch(s, 'sync', async () => {
      if (action === 'reconnect') return s.apply(partition, 'alice');
      if (action === 'reload') return s.apply(restartApp, 'alice');
      const ui = await s.read(actorUi, 'alice');
      const path = await s.read((w) =>
        present(w.actors.get('alice'), 'alice').currentPath()
      );
      await s.apply(tap, Handles.navBack);
      await ui.get(Handles.gameChoices).expect.visible();
      if (action === 'settings') {
        await online(s);
        await s.apply(tap, 'match-settings-connect-four');
      } else if (action === 'paste') {
        expect(path).toContain('visit=');
        await s.apply(openAddress, 'alice', path);
      }
    });
    if (action === 'reconnect') await s.apply(restoreActorConnection, 'alice');
    await noSearch(s);
    const ui = await s.read(actorUi, 'alice');
    await ui
      .get(action === 'back' ? Handles.gameChoices : 'multiplayer-find')
      .expect.visible();
  },
  120_000
);

test('a competing search accepted first by the server survives a refused Online press', async () => {
  await using s = await fresh();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  present(await s.read(readSpaceLink, 'alice'), 'a shared space');
  await duringLaunch(s, 'find', async () => {
    await s.apply(givenOpponentSearch, 'alice', '3+2');
  });
  const accepted = await s.until(searchOf, {
    maxMs: VISIT_MS,
    pred: (row) => row?.standing === 'waiting' && row.time_control === '3+2',
  });
  await staysWaiting(s, present(accepted, 'the earlier search').search_id);
}, 120_000);

test('Back before Find reaches the server still cancels across a disconnect', async () => {
  await using s = await fresh();
  await duringLaunch(s, 'find', async () => {
    await s.apply(tap, Handles.navBack);
    await s.apply(partition, 'alice');
  });
  await s.apply(restoreActorConnection, 'alice');
  await s.never(waitingSearchCount, { forMs: VISIT_MS, stepMs: 500 });
  const ui = await s.read(actorUi, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);
