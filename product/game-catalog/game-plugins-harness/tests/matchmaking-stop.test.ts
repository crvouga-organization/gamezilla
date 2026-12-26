import { expect, test } from 'bun:test';
import { sendMultiplayerCommand } from '@product/game-matchmaking-harness/multiplayer-commands';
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
import { readGameCuesHeard } from '@product/game-session-harness/game-cues-heard';
import { Handles } from '@product/test-ids-shared/handles';
import {
  restartApp,
  restoreNetwork,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { cutConnection } from '@product/test-world-harness/platform';
import { openConformanceHarness } from './conformance-world';

const actor = 'alice';
const mutations = '/api/mutations';

async function selectClock(s: OpenHarness) {
  await s.apply(signInWithGoogle, actor);
  await s.apply(givenGameSpace, actor);
  await s.apply(openFindingAnOpponent, actor, 'chess');
  const ui = await s.read(actorUi, actor);
  await ui.get('multiplayer-clock-select').tap();
  await ui.get('multiplayer-time-control-5-0').tap();
  await ui.get('multiplayer-find').wait('enabled');
  return ui;
}

async function startSearch(s: OpenHarness) {
  const ui = await selectClock(s);
  await ui.get('multiplayer-find').tap();
  await ui.get('multiplayer-waiting').expect.visible();
  return ui;
}

async function waitForSearch(
  s: OpenHarness,
  clock: string,
  standing: 'waiting' | 'ended'
) {
  const { search } = await s.until((world) => multiplayerView(world, actor), {
    maxMs: 5_000,
    pred: ({ search }) =>
      search?.time_control === clock && search.standing === standing,
  });
  return search?.search_id;
}

async function stopWithLostFindReply(
  s: OpenHarness,
  visibleBeforeStop: boolean
) {
  const ui = await selectClock(s);
  const net = await s.read((world) => world.harness.net);
  const held = net.holdHttp(actor, mutations);
  try {
    await ui.get('multiplayer-find').tap();
    await ui.get('multiplayer-waiting').wait('visible');
    await s.until(async () => held.requestsStarted() > 0, { maxMs: 5_000 });
    if (!visibleBeforeStop) {
      await ui.get(Handles.navBack).tap();
      expect(await s.read(waitingSearchCount)).toBe(0);
    }
    held.acceptWithoutAnswer();
    await s.until(waitingSearchCount, { maxMs: 5_000, pred: (n) => n === 1 });
    if (visibleBeforeStop) {
      await waitForSearch(s, '5+0', 'waiting');
      await ui.get(Handles.navBack).tap();
    }
    await cutConnection({ s }, actor);
  } finally {
    net.releaseHttp(actor, mutations);
  }
}

test.each([
  { restart: false, visibleBeforeStop: false },
  { restart: true, visibleBeforeStop: false },
  { restart: true, visibleBeforeStop: true },
])(
  'Stop survives a lost Find reply (offline restart $restart, search visible before Stop $visibleBeforeStop)',
  async ({ restart, visibleBeforeStop }) => {
    await using s = await openConformanceHarness();
    await stopWithLostFindReply(s, visibleBeforeStop);
    if (restart) await s.apply(restartApp, actor);
    await s.apply(restoreNetwork);
    await s.apply(openFindingAnOpponent, actor, 'chess');
    const first = await waitForSearch(s, '5+0', 'ended');
    expect(await s.read(waitingSearchCount)).toBe(0);
    const ui = await s.read(actorUi, actor);
    await ui.get('multiplayer-clock-select').tap();
    await ui.get('multiplayer-time-control-5-0').tap();
    await ui.get('multiplayer-find').wait('enabled');
    await ui.get('multiplayer-find').tap();
    expect(await waitForSearch(s, '5+0', 'waiting')).not.toBe(first);
    expect(await s.read(waitingSearchCount)).toBe(1);
  },
  60_000
);

test('a replacement search survives the earlier Stop reply and accepts its own Stop', async () => {
  await using s = await openConformanceHarness();
  const ui = await startSearch(s);
  const first = await waitForSearch(s, '5+0', 'waiting');
  const net = await s.read((world) => world.harness.net);
  net.holdHttp(actor, mutations).acceptWithoutAnswer();
  try {
    await ui.get(Handles.navBack).tap();
    expect(await waitForSearch(s, '5+0', 'ended')).toBe(first);
    await s.apply(givenOpponentSearch, actor, '3+0');
    await waitForSearch(s, '3+0', 'waiting');
  } finally {
    net.releaseHttp(actor, mutations);
  }
  await s.apply(openFindingAnOpponent, actor, 'chess');
  await ui.get('multiplayer-waiting').expect.visible();
  const stop = ui.get(Handles.navBack);
  await stop.wait('enabled');
  const replacement = (await s.read(multiplayerView, actor)).search;
  expect(replacement?.standing).toBe('waiting');
  expect(replacement?.search_id).not.toBe(first);
  await stop.tap();
  await ui.get(Handles.gameChoices).expect.visible();
  expect(await waitForSearch(s, '3+0', 'ended')).toBe(replacement?.search_id);
}, 60_000);

test('Stop after a clock change ends the new search when its Find reply is delayed across reconnect', async () => {
  await using s = await openConformanceHarness();
  const ui = await startSearch(s);
  await waitForSearch(s, '5+0', 'waiting');
  await ui.get(Handles.navBack).tap();
  await ui.get(Handles.gameChoices).expect.visible();
  await ui.get(Handles.gameChoice('multiplayer')).tap();
  await ui.get('multiplayer-clock-select').tap();
  await ui.get('multiplayer-time-control-3-0').tap();
  await waitForSearch(s, '5+0', 'ended');
  const net = await s.read((world) => world.harness.net);
  net.holdHttp(actor, mutations).acceptWithoutAnswer();
  try {
    await ui.get('multiplayer-find').tap();
    await waitForSearch(s, '3+0', 'waiting');
    await ui.get(Handles.navBack).tap();
    await cutConnection({ s }, actor);
  } finally {
    net.releaseHttp(actor, mutations);
  }
  await s.apply(restoreNetwork);
  await ui.get(Handles.gameChoices).expect.visible();
  await waitForSearch(s, '3+0', 'ended');
}, 60_000);

test('a late Stop reaching the server after pairing leaves the same game open', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(givenGameSpace, 'bob');
  const ui = await startSearch(s);
  await waitForSearch(s, '5+0', 'waiting');
  const board = ui.get('multiplayer-game');
  const net = await s.read((world) => world.harness.net);
  const held = net.holdHttp(actor, mutations, { admitted: true });
  let id: string;
  try {
    await ui.get(Handles.navBack).tap();
    await s.until(async () => held.requestsStarted() > 0, { maxMs: 5000 });
    expect(await s.read(waitingSearchCount)).toBe(1);
    await s.apply(sendMultiplayerCommand, 'bob', {
      name: 'findChessOpponent',
      args: { requestId: 'late-stop-match', timeControl: '5+0' },
    });
    const { games } = await s.read(storedMultiplayerSnapshot);
    const match = games[0];
    if (!match)
      throw new Error('Expected a committed match before releasing Stop');
    id = match.id;
    await board.expect.visible();
    expect(await board.attribute('data-game-id')).toBe(id);
  } finally {
    net.releaseHttp(actor, mutations);
  }
  await s.advanceTime(5_000);
  await board.expect.visible();
  expect(await board.attribute('data-game-id')).toBe(id);
  await ui.get('multiplayer-waiting').expect.hidden();
  expect(await s.read(waitingSearchCount)).toBe(0);
  const { games, current } = await s.read(storedMultiplayerSnapshot);
  expect(games.map((game) => [game.id, game.outcome])).toEqual([
    [id, 'ongoing'],
  ]);
  expect(current.map((row) => row.game_id)).toEqual([id, id]);
}, 60_000);

test('Back clears the wait and returns to the menu with start and stop sounds', async () => {
  await using s = await openConformanceHarness();
  const ui = await selectClock(s);
  const net = await s.read((world) => world.harness.net);
  await ui.get('multiplayer-find').tap();
  await ui.get('multiplayer-waiting').expect.visible();
  await waitForSearch(s, '5+0', 'waiting');
  await s.until((world) => readGameCuesHeard(world, actor), {
    maxMs: 5_000,
    pred: (cues) => cues.includes('searching'),
  });

  const held = net.holdHttp(actor, mutations, { admitted: true });
  try {
    await ui.get(Handles.navBack).tap();
    await s.until(async () => held.requestsStarted() > 0, { maxMs: 5_000 });
    await ui.get('multiplayer-waiting').expect.hidden();
    await s.until((world) => readGameCuesHeard(world, actor), {
      maxMs: 5_000,
      pred: (cues) => cues.includes('search-stopped'),
    });
  } finally {
    net.releaseHttp(actor, mutations);
  }
  await ui.get(Handles.gameChoices).expect.visible();
  await waitForSearch(s, '5+0', 'ended');
}, 60_000);
