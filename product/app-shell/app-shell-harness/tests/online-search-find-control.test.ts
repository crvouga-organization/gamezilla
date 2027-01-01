import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { multiplayerBoardShown } from '@product/game-matchmaking-harness/multiplayer-board';
import {
  matchSeatController,
  standaloneDeviceControl,
} from '@product/game-matchmaking-harness/multiplayer-device-control';
import { waitingSearchCount } from '@product/game-matchmaking-harness/multiplayer-reads';
import { openSpacesTab } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { playerIdOf } from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  MUTATIONS,
  pairWithBob,
  prepareBob,
  QUICK,
  serverSearch,
  startedTicketIds,
} from './online-search-admission-helpers';
import { startSearch } from './online-search-lease-helpers';
import { cancel, fresh, waiting } from './quick-match-helpers';

const laptopTap = scenarioAction({
  name: 'tapCompetingFind',
  act: async (world, id: string) =>
    (await actorUi(world, 'laptop')).get(id).tap(),
});

async function controller(s: OpenHarness) {
  const owner = present(await s.read(playerIdOf, 'alice'), 'Alice’s player');
  const db = await s.read((world) => world.harness.serverSql.sqlClient);
  const [row] = await db.query(sql<{ client_id: string; epoch: number }>`
    SELECT client_id, epoch FROM chess_multiplayer_device_control
    WHERE owner_id = ${owner} AND deleted_at IS NULL`);
  return present(row, 'Alice’s controller');
}

async function clientId(s: OpenHarness, device: 'alice' | 'laptop') {
  const proof = await s.read(standaloneDeviceControl, device);
  return present(proof, 'a standalone control proof').clientId;
}

async function setup(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(signInWithGoogleAsAccount, 'laptop', 'alice');
  const id = await startSearch(s);
  await cancel(s, id);
  const phone = await s.read(actorUi, 'alice');
  await phone.get(Handles.gameChoices).expect.visible({ timeoutMs: 4000 });
  await s.apply(openSpacesTab, 'laptop');
  for (const id of [
    Handles.spacesGamesTab,
    'browse-mode-online',
    'match-settings-chess',
    'multiplayer-clock-select',
    'multiplayer-time-control-3-2',
    'multiplayer-stakes-rated',
  ])
    await s.apply(laptopTap, id);
  const before = await controller(s);
  expect(before).toEqual({
    epoch: 1,
    client_id: await clientId(s, 'alice'),
  });
  return { id, before };
}

async function duringActivation<T>(s: OpenHarness, action: () => Promise<T>) {
  const net = await s.read((world) => world.harness.net);
  const first = net.holdHttp('laptop', MUTATIONS, { admitted: true });
  try {
    await s.apply(laptopTap, 'multiplayer-find');
    await s.until(() => first.requestsStarted() > 0, { maxMs: 4000 });
    net.releaseHttp('laptop', MUTATIONS);
    const second = net.holdHttp('laptop', MUTATIONS, { admitted: true });
    await s.until(() => second.requestsStarted() > 0, { maxMs: 4000 });
    return await action();
  } finally {
    net.releaseHttp('laptop', MUTATIONS);
  }
}

async function leaveLaptop(s: OpenHarness) {
  await s.apply(laptopTap, 'multiplayer-cancel-search');
  await s.advanceTime(500);
  await s.apply(openSpacesTab, 'laptop');
}

test('a fresh competing Find takes control only when the rated search starts', async () => {
  await using s = await fresh();
  const { id, before } = await setup(s);
  await duringActivation(s, async () => {
    expect(await controller(s)).toEqual(before);
    expect(await s.read(waitingSearchCount)).toBe(0);
  });
  const next = await waiting(s, '3+2', 'rated');
  expect(await s.read(startedTicketIds)).toEqual([id, next]);
  expect(await controller(s)).toEqual({
    epoch: 2,
    client_id: await clientId(s, 'laptop'),
  });
  const row = await s.read(serverSearch, next);
  await s.advanceTime(13_000);
  expect((await s.read(serverSearch, next)).lease_until_ms).toBeGreaterThan(
    row.lease_until_ms
  );
}, 120_000);

test('a withdrawn competing Find cannot take idle control or start a wait', async () => {
  await using s = await fresh();
  const { id, before } = await setup(s);
  await duringActivation(s, () => leaveLaptop(s));
  await s.advanceTime(2000);
  expect(await s.read(startedTicketIds)).toEqual([id]);
  expect(await s.read(waitingSearchCount)).toBe(0);
  expect(await controller(s)).toEqual(before);
}, 120_000);

test('a withdrawn competing Find leaves a newer phone search in control through renewal', async () => {
  await using s = await fresh();
  const { id, before } = await setup(s);
  const search = await duringActivation(s, async () => {
    await leaveLaptop(s);
    return s.read(serverSearch, await startSearch(s));
  });
  await s.advanceTime(13_000);
  expect(
    (await s.read(serverSearch, search.search_id)).lease_until_ms
  ).toBeGreaterThan(search.lease_until_ms);
  await s.advanceTime(20_000);
  const current = await s.read(serverSearch, search.search_id);
  expect(current).toMatchObject({
    standing: 'waiting',
    time_control: QUICK,
    stakes: 'casual',
  });
  expect(current.lease_until_ms).toBeGreaterThan(
    await s.read((world) => world.harness.clock.now())
  );
  expect(await controller(s)).toEqual(before);
  expect(await s.read(startedTicketIds)).toEqual([id, search.search_id]);
}, 120_000);

test('a withdrawn competing Find cannot take the phone’s seat in a newly paired game', async () => {
  await using s = await fresh();
  await prepareBob(s);
  const { before } = await setup(s);
  const gameId = await duringActivation(s, async () => {
    await leaveLaptop(s);
    await startSearch(s);
    expect(await pairWithBob(s)).toHaveLength(1);
    const phone = await s.read(actorUi, 'alice');
    await phone.get('multiplayer-game').expect.visible({ timeoutMs: 4000 });
    const board = await s.read(multiplayerBoardShown, 'alice');
    return present(board?.gameId, 'Alice’s game');
  });
  await s.advanceTime(2000);
  expect(await s.read(matchSeatController, 'alice', gameId)).toEqual({
    clientId: before.client_id,
    epoch: before.epoch,
  });
  expect(await s.read(multiplayerBoardShown, 'alice')).toMatchObject({
    gameId,
    outcome: 'ongoing',
    canMove: true,
  });
  expect(await controller(s)).toEqual(before);
}, 120_000);
