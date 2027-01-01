import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { multiplayerBoardShown } from '@product/game-matchmaking-harness/multiplayer-board';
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
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { HarnessNet } from '@product/test-world-harness/net';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  MUTATIONS,
  observePhone,
  type PhoneRequests,
  serverSearch,
  startedTicketIds,
} from './online-search-admission-helpers';
import {
  fresh,
  online,
  preferRated,
  searchOf,
  staysWaiting,
  tap,
  VISIT_MS,
  waiting,
} from './quick-match-helpers';

const QUICK = 'connect-four/5+0';

async function duringAdmittedStart<T>(
  s: OpenHarness,
  interrupt: (net: HarnessNet) => Promise<T>
) {
  await preferRated(s);
  await online(s);
  const { net, clock } = await s.read((world) => world.harness);
  const first = net.holdHttp('alice', MUTATIONS, { admitted: true });
  const started = clock.now();
  try {
    await s.apply(tap, 'browse-game-connect-four');
    await s.until(() => first.requestsStarted() > 0, { maxMs: VISIT_MS });
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-waiting').expect.visible();
    await ui
      .get('multiplayer-search-description')
      .expect.text('5+0 Connect Four', { exact: false });
    expect(first.requestsStarted()).toBe(1);
    expect(await s.read(startedTicketIds)).toEqual([]);
    expect(await s.read(searchOf)).toBeNull();
    const result = await interrupt(net);
    expect(clock.now() - started).toBeLessThan(VISIT_MS);
    return result;
  } finally {
    net.releaseHttp('alice', MUTATIONS);
  }
}

async function switchNetwork(s: OpenHarness) {
  await s.apply(partition, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-find').expect.visible();
  await s.apply(restoreActorConnection, 'alice');
  await ui.get('multiplayer-error').expect.visible();
  await ui.get('multiplayer-find').expect.visible();
}

test.each([
  'Back',
  'restart',
  'network switch',
  'reconnect and Back',
  'Chess settings',
] as const)(
  'the admitted first Online POST cannot enter the pool after %s',
  async (exit) => {
    await using s = await fresh();
    using phone = await observePhone(s);
    const destination =
      exit === 'Back' || exit === 'reconnect and Back'
        ? Handles.gameChoices
        : 'multiplayer-find';
    await duringAdmittedStart(s, async () => {
      if (exit === 'Back') {
        await s.apply(tap, Handles.navBack);
        const ui = await s.read(actorUi, 'alice');
        await ui.get('multiplayer-waiting').expect.hidden();
        return;
      }
      if (exit === 'restart') await s.apply(restartApp, 'alice');
      else if (exit === 'Chess settings') {
        await online(s);
        await s.apply(tap, 'match-settings-chess');
      } else {
        await switchNetwork(s);
        if (exit === 'reconnect and Back') await s.apply(tap, Handles.navBack);
      }
      await (await s.read(actorUi, 'alice')).get(destination).expect.visible();
    });
    await s.never(waitingSearchCount, { forMs: VISIT_MS, stepMs: 500 });
    expect(phone.starts).toMatchObject([
      { phase: 'prepare', timeControl: QUICK },
    ]);
    expect(await s.read(startedTicketIds)).toEqual([]);
    expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
    expect(await s.read(searchOf)).toBeNull();
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-waiting').expect.hidden();
    await ui.get(destination).expect.visible();
    if (exit === 'Chess settings') {
      await s.apply(tap, 'multiplayer-find');
      await waiting(s, '5+0');
    }
  },
  120_000
);

test('a manual rated search wins over an admitted casual POST after reconnect', async () => {
  await using s = await fresh();
  using phone = await observePhone(s);
  await duringAdmittedStart(s, async () => {
    await switchNetwork(s);
    await s.apply(tap, 'multiplayer-find');
    const ui = await s.read(actorUi, 'alice');
    await ui.get('multiplayer-search-description').expect.text('3+2', {
      exact: false,
    });
  });
  const id = await waiting(s, 'connect-four/3+2', 'rated');
  await staysWaiting(s, id);
  expect(
    phone.starts.filter((start) => start.timeControl === QUICK)
  ).toMatchObject([{ phase: 'prepare' }]);
  expect(await s.read(startedTicketIds)).toEqual([id]);
}, 120_000);

async function loseActivationReply(s: OpenHarness, phone: PhoneRequests) {
  return duringAdmittedStart(s, async (net) => {
    net.releaseHttp('alice', MUTATIONS);
    const activate = net.holdHttp('alice', MUTATIONS, { admitted: true });
    await s.until(() => activate.requestsStarted() > 0, { maxMs: 4000 });
    expect(phone.starts).toMatchObject([
      { phase: 'prepare', timeControl: QUICK },
    ]);
    expect(await s.read(startedTicketIds)).toEqual([]);
    expect(await s.read(waitingSearchCount)).toBe(0);
    await s.apply(partition, 'alice:events');
    net.holdHttp('alice', '/api/query');
    try {
      let replyHeld = false;
      activate.acceptWithoutAnswer(() => {
        replyHeld = true;
      });
      await s.until(() => replyHeld, { maxMs: 4000 });
      expect(activate.requestsStarted()).toBe(1);
      expect(phone.starts).toHaveLength(2);
      expect(phone.starts[1]).toMatchObject({
        phase: 'activate',
        timeControl: QUICK,
        requestId: phone.starts[0]?.requestId,
      });
      const ids = await s.read(startedTicketIds);
      expect(ids).toHaveLength(1);
      const committed = await s.read(
        serverSearch,
        present(ids[0], 'the activation')
      );
      expect(committed).toMatchObject({
        standing: 'waiting',
        ended_at: null,
        time_control: QUICK,
        stakes: 'casual',
      });
      expect(await s.read(searchOf)).toBeNull();
      await s.apply(partition, 'alice');
      const ui = await s.read(actorUi, 'alice');
      await ui.get('multiplayer-find').expect.visible();
      await ui.get('multiplayer-waiting').expect.hidden();
      expect(await s.read(searchOf)).toBeNull();
      return committed;
    } finally {
      net.releaseHttp('alice', '/api/query');
      await s.apply(restoreActorConnection, 'alice:events');
    }
  });
}

async function prepareBob(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(startSpace, 'bob');
  present(await s.read(readSpaceLink, 'bob'), 'Bob’s shared space');
}

async function pairWithBob(s: OpenHarness) {
  await s.apply(givenOpponentSearch, 'bob', QUICK);
  await s.apply(pairGameOpponents, 'bob', true);
  return (await s.read(storedMultiplayerSnapshot)).games;
}

test.each(['reconnect', 'offline Back', 'offline restart'] as const)(
  'after a lost activation reply, %s stops the exact ticket before its lease expires',
  async (route) => {
    await using s = await fresh();
    if (route === 'offline Back') await prepareBob(s);
    using phone = await observePhone(s);
    const committed = await loseActivationReply(s, phone);
    const id = committed.search_id;
    if (route === 'offline restart') await s.apply(restartApp, 'alice');
    const ui = await s.read(actorUi, 'alice');
    if (route === 'offline Back') {
      await s.apply(tap, Handles.navBack);
      await ui.get(Handles.gameChoices).expect.visible();
    }
    expect(await s.read(serverSearch, id)).toEqual(committed);
    await s.apply(restoreActorConnection, 'alice');
    const stopped = await s.until((world) => serverSearch(world, id), {
      maxMs: 4000,
      pred: (row) => row.standing === 'ended',
    });
    expect(present(stopped.ended_at, 'the stopped ticket')).toBeLessThan(
      committed.lease_until_ms
    );
    expect(stopped.lease_until_ms).toBe(committed.lease_until_ms);
    expect(await s.read(waitingSearchCount)).toBe(0);
    const destination =
      route === 'offline Back' ? Handles.gameChoices : 'multiplayer-find';
    await ui.get(destination).expect.visible();
    await ui.get('multiplayer-waiting').expect.hidden();
    if (route === 'offline Back') {
      expect(await s.read((world) => world.harness.clock.now())).toBeLessThan(
        committed.lease_until_ms
      );
      expect(await pairWithBob(s)).toHaveLength(0);
      expect(await s.read(waitingSearchCount)).toBe(1);
    }
    await s.advanceTime(33_000);
    phone.expectRecovery(id);
    expect(await s.read(serverSearch, id)).toEqual(stopped);
    expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
    const local = await s.read(searchOf);
    if (local !== null)
      expect(local).toMatchObject({ search_id: id, standing: 'ended' });
    await ui.get(destination).expect.visible();
    await ui.get('multiplayer-waiting').expect.hidden();
  },
  120_000
);

test('a delayed recovery Stop cannot renew the unconfirmed ticket when the phone reconnects', async () => {
  await using s = await fresh();
  using phone = await observePhone(s);
  const committed = await loseActivationReply(s, phone);
  const id = committed.search_id;
  const net = await s.read((world) => world.harness.net);
  const recovery = net.holdHttp('alice', MUTATIONS, { admitted: true });
  try {
    await s.apply(restoreActorConnection, 'alice');
    await s.until(() => recovery.requestsStarted() > 0, { maxMs: 4000 });
    await s.advanceTime(11_000);
    expect(await s.read(serverSearch, id)).toEqual(committed);
  } finally {
    net.releaseHttp('alice', MUTATIONS);
  }
  await s.until((world) => serverSearch(world, id), {
    maxMs: 4000,
    pred: (row) => row.standing === 'ended',
  });
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-find').expect.visible();
  await ui.get('multiplayer-waiting').expect.hidden();
  await s.apply(tap, Handles.navBack);
  await ui.get(Handles.gameChoices).expect.visible();
  phone.expectRecovery(id);
  expect(await s.read(startedTicketIds)).toEqual([id]);
  expect(await s.read(waitingSearchCount)).toBe(0);
}, 120_000);

test('a game formed before lost activation recovery stays playable on the phone', async () => {
  await using s = await fresh();
  await prepareBob(s);
  using phone = await observePhone(s);
  const committed = await loseActivationReply(s, phone);
  const games = await pairWithBob(s);
  expect(games).toHaveLength(1);
  const game = present(games[0], 'the game formed while offline');
  expect(game).toMatchObject({ outcome: 'ongoing', time_control: QUICK });
  await s.apply(restoreActorConnection, 'alice');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('multiplayer-game').expect.visible({ timeoutMs: VISIT_MS });
  await s.advanceTime(11_000);
  phone.expectRecovery(committed.search_id);
  expect(await s.read(multiplayerBoardShown, 'alice')).toMatchObject({
    gameId: game.id,
    outcome: 'ongoing',
    canMove: true,
  });
  await ui.get('multiplayer-waiting').expect.hidden();
  expect(await s.read(searchOf)).toMatchObject({
    search_id: committed.search_id,
    standing: 'matched',
    match_id: game.match_id,
  });
  expect(await s.read(waitingSearchCount)).toBe(0);
  expect((await s.read(storedMultiplayerSnapshot)).games).toMatchObject([
    { id: game.id, outcome: 'ongoing' },
  ]);
}, 120_000);

const laptopTap = scenarioAction({
  name: 'tapMatchControlOnLaptop',
  act: async (world, id: string) =>
    (await actorUi(world, 'laptop')).get(id).tap(),
});

async function laptopOnline(s: OpenHarness) {
  await s.apply(openSpacesTab, 'laptop');
  await s.apply(laptopTap, Handles.spacesGamesTab);
  await s.apply(laptopTap, 'browse-mode-online');
}

async function laptopSearch(world: ProductHarness) {
  return (await multiplayerView(world, 'laptop')).search;
}

test('phone recovery leaves a replacement laptop search on identical terms in control', async () => {
  await using s = await fresh();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(signInWithGoogleAsAccount, 'laptop', 'alice');
  using phone = await observePhone(s);
  const first = await loseActivationReply(s, phone);
  await s.apply(tap, Handles.navBack);
  const ui = await s.read(actorUi, 'alice');
  await ui.get(Handles.gameChoices).expect.visible();

  await laptopOnline(s);
  await s.apply(laptopTap, 'match-settings-connect-four');
  const laptop = await s.read(actorUi, 'laptop');
  await laptop.get('multiplayer-cancel-search').expect.visible();
  expect(await s.read(laptopSearch)).toMatchObject({
    search_id: first.search_id,
    standing: 'waiting',
  });
  await s.apply(laptopTap, 'multiplayer-cancel-search');
  await s.until(laptopSearch, {
    maxMs: 4000,
    pred: (row) => row?.standing === 'ended',
  });
  await laptopOnline(s);
  await s.apply(laptopTap, 'browse-game-connect-four');
  const replacement = await s.until(laptopSearch, {
    maxMs: VISIT_MS,
    pred: (row) => row?.standing === 'waiting',
  });
  const id = present(replacement, 'the replacement laptop search').search_id;
  expect(id).not.toBe(first.search_id);
  const before = await s.read(serverSearch, id);
  expect(before).toMatchObject({
    standing: 'waiting',
    time_control: QUICK,
    stakes: 'casual',
  });
  await s.apply(restoreActorConnection, 'alice');
  await s.advanceTime(12_000);
  phone.expectRecovery(first.search_id);
  expect(await s.read(startedTicketIds)).toEqual([first.search_id, id]);
  expect(await s.read(waitingSearchCount)).toBe(1);
  expect((await s.read(serverSearch, id)).lease_until_ms).toBeGreaterThan(
    before.lease_until_ms
  );
  expect(await s.read(laptopSearch)).toEqual(replacement);
  expect(await s.read(searchOf)).toEqual(replacement);
  await laptop.get('multiplayer-waiting').expect.visible();
  await ui.get(Handles.gameChoices).expect.visible();
}, 120_000);
