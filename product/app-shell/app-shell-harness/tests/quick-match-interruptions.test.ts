import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { waitingSearchCount } from '@product/game-matchmaking-harness/multiplayer-reads';
import { openSpacesTab } from '@product/spaces-harness/space-actions';
import {
  controlHere,
  deviceControlStatus,
} from '@product/spaces-harness/space-device-control-ui';
import { Handles } from '@product/test-ids-shared/handles';
import {
  partition,
  restartApp,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  cancel,
  duringLaunch,
  fresh,
  noSearch,
  online,
  preferRated,
  searchOf,
  shareWithLaptop,
  staysWaiting,
  tap,
  VISIT_MS,
  waiting,
} from './quick-match-helpers';

async function holdOnlineFind(s: OpenHarness, interrupt: () => Promise<void>) {
  await preferRated(s);
  await duringLaunch(s, 'find', async () => {
    const ui = await s.read(actorUi, 'alice');
    await ui
      .get('multiplayer-search-description')
      .expect.text('5+0 Connect Four', { exact: false });
    await ui.get('multiplayer-cancel-search').expect.visible();
    expect(await s.read(searchOf)).toBeNull();
    await interrupt();
  });
}

async function reconnectWithoutSearch(s: OpenHarness, offlineMs = 31_000) {
  await s.never(waitingSearchCount, { forMs: offlineMs, stepMs: 500 });
  await s.apply(restoreActorConnection, 'alice');
  expect(await s.read(waitingSearchCount)).toBe(0);
  await s.never(waitingSearchCount, { forMs: VISIT_MS, stepMs: 500 });
  expect(await s.read(searchOf)).toBeNull();
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-waiting').expect.hidden();
}

test.each([
  'opening Chess settings',
  'restarting in the lobby',
  'staying on Find',
] as const)(
  'reconnecting after %s cannot start an unconfirmed Online search',
  async (action) => {
    await using s = await fresh();
    await holdOnlineFind(s, async () => {
      await s.apply(partition, 'alice');
      await s.never(waitingSearchCount, { forMs: 1000, stepMs: 200 });
      if (action === 'opening Chess settings') {
        await online(s);
        await s.apply(tap, 'match-settings-chess');
        const ui = await s.read(actorUi, 'alice');
        await ui.get('multiplayer-find').expect.visible();
      } else if (action === 'restarting in the lobby') {
        await s.apply(openSpacesTab, 'alice');
        await s.apply(restartApp, 'alice');
      }
    });
    await reconnectWithoutSearch(s);
    const ui = await s.read(actorUi, 'alice');
    if (action === 'restarting in the lobby') {
      await ui.get(Handles.spacesGamesTab).expect.visible();
    } else {
      await ui.get('multiplayer-find').expect.visible();
    }
    if (action === 'opening Chess settings') {
      await s.apply(tap, 'multiplayer-find');
      await waiting(s, '5+0');
    }
  },
  120_000
);

test('a brief disconnect cannot revive an unconfirmed Online search', async () => {
  await using s = await fresh();
  await holdOnlineFind(s, () => s.apply(partition, 'alice'));
  await reconnectWithoutSearch(s, 2000);
  await online(s);
  await s.apply(tap, 'browse-game-chess');
  await waiting(s, '5+0');
}, 120_000);

test('a delayed Online request starts once while the player keeps waiting', async () => {
  await using s = await fresh();
  await holdOnlineFind(s, async () => {
    await s.never(waitingSearchCount, { forMs: 2000, stepMs: 200 });
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-waiting').expect.visible();
    await ui.get('multiplayer-cancel-search').expect.visible();
  });
  const search = await waiting(s, 'connect-four/5+0');
  await staysWaiting(s, search);
  await cancel(s, search);
}, 120_000);

test('Cancel during the visible wait survives a disconnect and restart', async () => {
  await using s = await fresh();
  await holdOnlineFind(s, async () => {
    await s.apply(tap, 'multiplayer-cancel-search');
    await s.apply(partition, 'alice');
    await s.never(waitingSearchCount, { forMs: 1000, stepMs: 200 });
  });
  await s.apply(restartApp, 'alice');
  await reconnectWithoutSearch(s);
}, 120_000);

test.each([
  ['People', Handles.spaceMembersButton],
  ['Space settings', Handles.spaceSettings],
] as const)(
  'opening %s during first sync stops Online even after closing it',
  async (_, trigger) => {
    await using s = await fresh();
    await duringLaunch(s, 'sync', async () => {
      await s.apply(tap, trigger);
      const ui = await s.read(actorUi, 'alice');
      await ui.get(Handles.spaceMembersClose).expect.visible();
    });
    const ui = await s.read(actorUi, 'alice');
    await noSearch(s, 2000);
    await ui.get(Handles.spaceMembersClose).expect.visible();
    await s.apply(tap, Handles.spaceMembersClose);
    await ui.get(Handles.spaceMembersClose).expect.hidden();
    await noSearch(s);
    await ui.get('multiplayer-find').expect.visible();
    await s.apply(tap, 'multiplayer-find');
    await waiting(s, 'connect-four/5+0');
  },
  120_000
);

test('a refused quick match offers a new search with the visible manual settings', async () => {
  await using s = await fresh();
  await shareWithLaptop(s);
  await holdOnlineFind(s, async () => {
    await s.apply(controlHere, 'laptop');
    expect(await s.read(deviceControlStatus, 'alice')).toBe('following');
  });
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-error').expect.visible({ timeoutMs: VISIT_MS });
  await s.apply(controlHere, 'alice');
  expect(await s.read(deviceControlStatus, 'alice')).toBe('controlling');
  await ui.get('multiplayer-find').expect.visible();
  await ui.get('multiplayer-error').expect.text('Use this device', {
    exact: false,
  });
  expect(await ui.get('multiplayer-clock-select').attribute('data-value')).toBe(
    '3+2'
  );
  expect(
    await ui.get('multiplayer-stakes-rated').attribute('aria-checked')
  ).toBe('true');
  expect(await s.read(waitingSearchCount)).toBe(0);
  expect(await ui.get('multiplayer-find').text()).toBe('Find an opponent');
  await s.apply(tap, 'multiplayer-find');
  const search = await waiting(s, 'connect-four/3+2', 'rated');
  await cancel(s, search);
}, 120_000);

const CLOCK = 'Casual · 2 players · 5 min each';
const LIVE = 'Casual · 2 players · Real time';
const FORMATS = [
  ['chess', CLOCK, '5+0'],
  ['battleship', CLOCK, 'battleship/5+0'],
  ['connect-four', CLOCK, 'connect-four/5+0'],
  ['quoridor', CLOCK, 'quoridor/5+0'],
  ['word-tiles', CLOCK, 'word-tiles/5+0'],
  ['hearts', 'Casual · 4 players · 30s per turn', 'hearts/play'],
  ['pong', LIVE, 'pong/play'],
  ['light-cycles', LIVE, 'light-cycles/play'],
] as const;

test('Online advertises, starts and cancels the same casual format for every game', async () => {
  await using s = await fresh();
  const ui = await s.read(actorUi, 'alice');
  for (const [game, terms, control] of FORMATS) {
    await online(s);
    const row = `browse-game-${game}`;
    await ui.get(row).expect.text(terms, { exact: false });
    await s.apply(tap, row);
    const search = await waiting(s, control);
    await ui.get('multiplayer-cancel-search').expect.visible();
    await cancel(s, search);
    expect(await s.read(waitingSearchCount)).toBe(0);
  }
}, 120_000);
