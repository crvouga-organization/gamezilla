import { expect, test } from 'bun:test';
import { givenOpponentSearch } from '@libs/game-matchmaking-harness-ts/multiplayer-fixtures';
import {
  multiplayerView,
  storedMultiplayerSnapshot,
  waitingSearchCount,
} from '@libs/game-matchmaking-harness-ts/multiplayer-reads';
import {
  givenGameSpace,
  openFindingAnOpponent,
} from '@libs/game-matchmaking-harness-ts/opponent-seeking';
import { restartApp, restoreNetwork } from '@libs/harness-ts/actions';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { playerIdOf } from '@libs/harness-ts/identity';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { cutConnection } from '@libs/harness-ts/platform';
import { openConformanceHarness } from './conformance-world';

const actor = 'alice';
const mutations = '/api/mutations';
const clocks = { chess: '5+0', 'connect-four': 'connect-four/5+0' };

async function prepare(s: OpenHarness, gameId: keyof typeof clocks = 'chess') {
  for (const person of ['bob', actor]) {
    await s.apply(signInWithGoogle, person);
    await s.apply(givenGameSpace, person);
  }
  await s.apply(givenOpponentSearch, 'bob', clocks[gameId]);
  await s.apply(openFindingAnOpponent, actor, gameId);
  const ui = await s.read(actorUi, actor);
  await ui.get('multiplayer-time-control-5-0').tap();
  await ui.get('multiplayer-find').wait('enabled');
  expect(await s.read(waitingSearchCount)).toBe(1);
  return ui;
}

async function stopPendingFindAndReconnect(
  s: OpenHarness,
  gameId: keyof typeof clocks,
  restart = false
) {
  const ui = await prepare(s, gameId);
  const net = await s.read((world) => world.harness.net);
  const held = net.holdHttp(actor, mutations);
  try {
    await ui.get('multiplayer-find').tap();
    await ui.get('multiplayer-stop').wait('enabled');
    await s.until(async () => held.requestsStarted() > 0, { maxMs: 5_000 });
    expect(held.requestsStarted()).toBeGreaterThan(0);
    expect(await s.read(waitingSearchCount)).toBe(1);
    expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
    await ui.get('multiplayer-stop').tap();
    await cutConnection({ s }, actor);
  } finally {
    net.releaseHttp(actor, mutations);
  }
  expect(await s.read(waitingSearchCount)).toBe(1);
  expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
  if (restart) await s.apply(restartApp, actor);
  await s.apply(restoreNetwork);
  return ui;
}

test('Stop before Find reaches the server keeps a waiting opponent unmatched after reconnect', async () => {
  await using s = await openConformanceHarness();
  const ui = await stopPendingFindAndReconnect(s, 'chess');
  await s.advanceTime(5_000);
  const { games } = await s.read(storedMultiplayerSnapshot);
  expect(games).toHaveLength(0);
  expect(await s.read(waitingSearchCount)).toBe(1);
  await ui.get('multiplayer-find').expect.visible();
}, 60_000);

test.each(['chess', 'connect-four'] as const)(
  '%s matches the waiting opponent exactly once after cancelling an unsent Find and searching again',
  async (gameId) => {
    await using s = await openConformanceHarness();
    const ui = await stopPendingFindAndReconnect(s, gameId);
    await s.advanceTime(5_000);
    const find = ui.get('multiplayer-find');
    await find.wait('enabled');
    expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
    expect(await s.read(waitingSearchCount)).toBe(1);

    await ui.get('multiplayer-time-control-5-0').tap();
    await find.tap();
    const board = ui.get('multiplayer-game');
    await board.expect.visible();
    const id = await board.attribute('data-game-id');
    if (!id) throw new Error('Expected a game ID after Find');
    await s.advanceTime(5_000);
    const { games, current } = await s.read(storedMultiplayerSnapshot);
    expect(games.map((game) => [game.id, game.time_control])).toEqual([
      [id, clocks[gameId]],
    ]);
    expect(current.map((row) => row.game_id)).toEqual([id, id]);
    for (const player of [actor, 'bob']) {
      const owner = await s.read(playerIdOf, player);
      expect(current.some((row) => row.owner_id === owner)).toBe(true);
    }
    expect(await s.read(waitingSearchCount)).toBe(0);
  },
  60_000
);

test('a committed game survives reconnect while the Find reply is missing', async () => {
  await using s = await openConformanceHarness();
  const ui = await prepare(s);
  const net = await s.read((world) => world.harness.net);
  net.holdHttp(actor, mutations).acceptWithoutAnswer();
  let id: string;
  try {
    await ui.get('multiplayer-find').tap();
    const { games } = await s.until(storedMultiplayerSnapshot, {
      maxMs: 5000,
      pred: ({ games }) => games.length === 1,
    });
    const match = games[0];
    if (!match) throw new Error('Game missing after Find');
    id = match.id;
    expect(await s.read(waitingSearchCount)).toBe(0);
    await ui.get('multiplayer-stop').expect.hidden();
    await cutConnection({ s }, actor);
  } finally {
    net.releaseHttp(actor, mutations);
  }
  await s.apply(restoreNetwork);
  await s.until((world) => multiplayerView(world, actor), {
    maxMs: 5000,
    pred: ({ game }) => game?.id === id,
  });
  expect(
    (await s.read(storedMultiplayerSnapshot)).games.map((game) => game.id)
  ).toEqual([id]);
  await ui.get('multiplayer-game').expect.visible();
}, 60_000);

test('a cancelled Find stays cancelled when the app restarts offline', async () => {
  await using s = await openConformanceHarness();
  await stopPendingFindAndReconnect(s, 'chess', true);
  await s.advanceTime(5_000);
  expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
  expect(await s.read(waitingSearchCount)).toBe(1);
  await s.apply(openFindingAnOpponent, actor, 'chess');
  const ui = await s.read(actorUi, actor);
  await ui.get('multiplayer-find').wait('enabled');
}, 60_000);
