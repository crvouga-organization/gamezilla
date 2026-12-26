import { expect, test } from 'bun:test';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { givenOpponentSearch } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import {
  multiplayerView,
  storedMultiplayerSnapshot,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import {
  givenGameSpace,
  openFindingAnOpponent,
} from '@product/game-matchmaking-harness/opponent-seeking';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { Handles } from '@product/test-ids-shared/handles';
import {
  restartApp,
  restoreNetwork,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { playerIdOf } from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { cutConnection } from '@product/test-world-harness/platform';
import { openConformanceHarness } from './conformance-world';

const actor = 'alice';
const mutations = '/api/mutations';
const queues = HARNESS_GAMES.flatMap(({ shared }) => {
  const capability = shared.registration.capabilities.matchmaking;
  if (!capability) return [];
  const seats = gameSides(shared.registration.rules);
  return [
    {
      gameId: shared.id,
      clock: capability.namespace + (capability.clockChoices ? '5+0' : 'play'),
      people: [actor, 'bob', 'carol', 'dave'].slice(0, seats.length),
    },
  ];
});

type Pool = (typeof queues)[number];
function chess() {
  const pool = queues.find((q) => q.gameId === 'chess');
  if (!pool) throw new Error('Chess pool unavailable');
  return pool;
}

async function prepare(s: OpenHarness, pool: Pool) {
  const { people, gameId, clock } = pool;
  for (const person of people) {
    await s.apply(signInWithGoogle, person);
    await s.apply(givenGameSpace, person);
    if (person !== actor) await s.apply(givenOpponentSearch, person, clock);
  }
  await s.apply(openFindingAnOpponent, actor, gameId);
  const ui = await s.read(actorUi, actor);
  if (!pool.clock.endsWith('/play')) {
    await ui.get('multiplayer-clock-select').tap();
    await ui.get('multiplayer-time-control-5-0').tap();
  }
  await ui.get('multiplayer-find').wait('enabled');
  expect(await s.read(waitingSearchCount)).toBe(pool.people.length - 1);
  return ui;
}

async function stopPendingFindAndReconnect(
  s: OpenHarness,
  pool: Pool,
  restart = false
) {
  const ui = await prepare(s, pool);
  const net = await s.read((world) => world.harness.net);
  const held = net.holdHttp(actor, mutations);
  try {
    await ui.get('multiplayer-find').tap();
    await ui.get('multiplayer-waiting').wait('visible');
    await s.until(async () => held.requestsStarted() > 0, { maxMs: 5_000 });
    expect(held.requestsStarted()).toBeGreaterThan(0);
    expect(await s.read(waitingSearchCount)).toBe(pool.people.length - 1);
    expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
    await ui.get(Handles.navBack).tap();
    await cutConnection({ s }, actor);
  } finally {
    net.releaseHttp(actor, mutations);
  }
  expect(await s.read(waitingSearchCount)).toBe(pool.people.length - 1);
  expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
  if (restart) await s.apply(restartApp, actor);
  await s.apply(restoreNetwork);
  return ui;
}

test('Stop before Find reaches the server keeps a waiting opponent unmatched after reconnect', async () => {
  await using s = await openConformanceHarness();
  const ui = await stopPendingFindAndReconnect(s, chess());
  await s.advanceTime(5_000);
  const { games } = await s.read(storedMultiplayerSnapshot);
  expect(games).toHaveLength(0);
  expect(await s.read(waitingSearchCount)).toBe(1);
  await ui.get(Handles.gameChoices).expect.visible();
}, 60_000);

test.each(queues)(
  '$gameId matches the waiting opponents exactly once after cancelling an unsent Find and searching again',
  async (pool) => {
    await using s = await openConformanceHarness();
    const ui = await stopPendingFindAndReconnect(s, pool);
    await s.advanceTime(5_000);
    await ui.get(Handles.gameChoices).expect.visible();
    await s.apply(openFindingAnOpponent, actor, pool.gameId);
    const find = ui.get('multiplayer-find');
    await find.wait('enabled');
    expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
    expect(await s.read(waitingSearchCount)).toBe(pool.people.length - 1);

    if (!pool.clock.endsWith('/play')) {
      await ui.get('multiplayer-clock-select').tap();
      await ui.get('multiplayer-time-control-5-0').tap();
    }
    await find.tap();
    const board = ui.get('multiplayer-game');
    await board.expect.visible();
    const id = await board.attribute('data-game-id');
    if (!id) throw new Error('Expected a game ID after Find');
    await s.advanceTime(5_000);
    const { games, current } = await s.read(storedMultiplayerSnapshot);
    expect(games.map((game) => [game.id, game.time_control])).toEqual([
      [id, pool.clock],
    ]);
    expect(current.map((row) => row.game_id)).toEqual(
      pool.people.map(() => id)
    );
    for (const player of pool.people) {
      const owner = await s.read(playerIdOf, player);
      expect(current.some((row) => row.owner_id === owner)).toBe(true);
    }
    expect(await s.read(waitingSearchCount)).toBe(0);
  },
  60_000
);

test.each(
  queues.filter((pool) =>
    ['chess', 'word-tiles-3', 'word-tiles-4'].includes(pool.gameId)
  )
)(
  '$gameId committed game survives reconnect while the Find reply is missing',
  async (pool) => {
    await using s = await openConformanceHarness();
    const ui = await prepare(s, pool);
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
      await ui.get('multiplayer-waiting').expect.hidden();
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
    const board = ui.get('multiplayer-game');
    await board.expect.visible();
    expect(await board.attribute('data-game-id')).toBe(id);
    const { current } = await s.read(storedMultiplayerSnapshot);
    expect(current.map((row) => row.game_id)).toEqual(
      pool.people.map(() => id)
    );
  },
  60_000
);

test('a cancelled Find stays cancelled when the app restarts offline', async () => {
  await using s = await openConformanceHarness();
  await stopPendingFindAndReconnect(s, chess(), true);
  await s.advanceTime(5_000);
  expect((await s.read(storedMultiplayerSnapshot)).games).toHaveLength(0);
  expect(await s.read(waitingSearchCount)).toBe(1);
  await s.apply(openFindingAnOpponent, actor, 'chess');
  const ui = await s.read(actorUi, actor);
  await ui.get('multiplayer-find').wait('enabled');
}, 60_000);
