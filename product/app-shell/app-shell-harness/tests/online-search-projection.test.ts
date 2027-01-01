import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { APP_COMPOSITION } from '@product/app-shell-harness/app-composition';
import { multiplayerBoardShown } from '@product/game-matchmaking-harness/multiplayer-board';
import {
  storedMultiplayerSnapshot,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import {
  openSpacesTab,
  returnToOwnSpace,
} from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import {
  leaveApp,
  partition,
  restoreActorConnection,
  returnToApp,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import {
  type OpenHarness,
  openHarness,
} from '@product/test-world-harness/open-harness';
import { press } from './action-meter';
import {
  MUTATIONS,
  observePhone,
  QUICK,
  serverSearch,
  startedTicketIds,
} from './online-search-admission-helpers';
import { online, searchOf, tap, waiting } from './quick-match-helpers';

const system = defineProductSystem(APP_COMPOSITION, { inProcessPubSub: {} });

async function waitForEvents(s: OpenHarness) {
  const client = await s.read(({ harness }) => harness.spawnClient('alice'));
  await s.until(() => Boolean(client.env.directMessages.liveRequest), {
    maxMs: 8000,
  });
}

async function settings(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(openSpacesTab, 'bob');
  await s.apply(press, 'bob', Handles.spacesGamesTab);
  await s.apply(press, 'bob', 'browse-mode-online');
  await s.apply(press, 'bob', 'match-settings-connect-four');
  await s.apply(signInWithGoogle, 'alice');
  await online(s);
  await s.apply(tap, 'match-settings-connect-four');
  await waitForEvents(s);
}

async function startOverHttp(s: OpenHarness) {
  await settings(s);
  await s.apply(partition, 'alice:events');
  await s.apply(tap, 'multiplayer-find');
  await s.until(waitingSearchCount, { maxMs: 4000, pred: (n) => n === 1 });
  return present((await s.read(startedTicketIds))[0], 'the admitted search');
}

async function joinBob(s: OpenHarness, id: string) {
  expect(await s.read(startedTicketIds)).toEqual([id]);
  await s.apply(press, 'bob', 'multiplayer-find');
  const bob = await s.read(actorUi, 'bob');
  await bob.get('multiplayer-game').expect.visible({ timeoutMs: 2500 });
  expect(await s.read(waitingSearchCount)).toBe(0);
}

async function expectMatch(s: OpenHarness, id: string, timeoutMs: number) {
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-game').expect.visible({ timeoutMs });
  await ui.get('multiplayer-waiting').expect.hidden();
  const [game] = (await s.read(storedMultiplayerSnapshot)).games;
  expect(await s.read(searchOf)).toMatchObject({
    search_id: id,
    standing: 'matched',
    match_id: present(game, 'the match').id,
  });
}

async function playOpeningMove(s: OpenHarness, revision: number) {
  const alice = await s.read(multiplayerBoardShown, 'alice');
  const ui = await s.read(actorUi, alice.canMove ? 'alice' : 'bob');
  const column = ui.get('multiplayer-board-column-4');
  await column.wait('enabled', { timeoutMs: 2000 });
  await column.key('enter');
  for (const actor of ['alice', 'bob'])
    await s.until((world) => multiplayerBoardShown(world, actor), {
      maxMs: 2000,
      pred: (board) =>
        board.revision === revision && board.outcome === 'ongoing',
    });
}

test('an HTTP search opens a match formed before the waiting row arrives', async () => {
  await using s = await openHarness(system, { mode: 'fast', seed: 1 });
  const id = await startOverHttp(s);
  expect(await s.read(searchOf)).toBeNull();
  await joinBob(s, id);
  await expectMatch(s, id, 2500);
  await playOpeningMove(s, 1);
  await playOpeningMove(s, 2);
  await s.advanceTime(31_000);
  expect((await s.read(storedMultiplayerSnapshot)).games).toMatchObject([
    { outcome: 'ongoing' },
  ]);
}, 120_000);

test('an HTTP search renews the same lease and discovers a later pairing', async () => {
  await using s = await openHarness(system, { mode: 'fast', seed: 1 });
  const id = await startOverHttp(s);
  const first = await s.read(serverSearch, id);
  expect(await waiting(s, QUICK)).toBe(id);
  await s.advanceTime(42_000);
  const now = await s.read(({ harness }) => harness.clock.now());
  expect(Number(first.lease_until_ms)).toBeLessThan(now);
  const renewed = await s.read(serverSearch, id);
  expect(Number(renewed.lease_until_ms)).toBeGreaterThan(now);
  expect(await waiting(s, QUICK)).toBe(id);
  await s.apply(restoreActorConnection, 'alice:events');
  await waitForEvents(s);
  await s.advanceTime(12_000);
  await s.apply(partition, 'alice:events');
  await joinBob(s, id);
  await expectMatch(s, id, 12_000);
  await playOpeningMove(s, 1);
}, 120_000);

test('losing events after preparation preserves the confirmed search and a match formed while asleep', async () => {
  await using s = await openHarness(system, { mode: 'fast', seed: 1 });
  await settings(s);
  using phone = await observePhone(s);
  const net = await s.read(({ harness }) => harness.net);
  const activation = net.holdHttp('alice', MUTATIONS, { admitted: true });
  try {
    await s.apply(tap, 'multiplayer-find');
    await s.until(() => activation.requestsStarted() === 1, { maxMs: 4000 });
    await s.apply(partition, 'alice:events');
  } finally {
    net.releaseHttp('alice', MUTATIONS);
  }
  const id = await waiting(s, QUICK);
  expect(phone.starts).toMatchObject([{ phase: 'activate' }]);
  await s.apply(leaveApp, 'alice');
  await s.advanceTime(20_000);
  await joinBob(s, id);
  await s.advanceTime(12_000);
  await s.apply(returnToApp, 'alice');
  await expectMatch(s, id, 2500);
}, 120_000);

test('returning to a search minimized before its first row catches a pairing', async () => {
  await using s = await openHarness(system, { mode: 'fast', seed: 1 });
  const id = await startOverHttp(s);
  await s.advanceTime(500);
  expect(await s.read(searchOf)).toBeNull();
  await s.apply(openSpacesTab, 'alice');
  await s.advanceTime(3000);
  await joinBob(s, id);
  await s.apply(tap, Handles.spacesActiveTab);
  await s.apply(returnToOwnSpace, 'alice');
  await expectMatch(s, id, 2500);
}, 120_000);
